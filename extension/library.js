(() => {
  const isMac = /mac/i.test(navigator.platform);
  const uid = () => crypto.randomUUID().slice(0, 8);
  const NEW_FOLDER = 'new-folder';
  const FOLDER_KEYS = '123456789';
  const PROMPT_KEYS = 'abcdefghijklmnopqrstuvwxyz';
  const MENU_KEY = 'Alt+KeyV';    // opens the voice menu while the library is open

  const starter = () => ({
    version: 1,
    openKey: 'Alt+KeyQ',
    folders: [{
      id: uid(), name: 'Getting started', prompts: [{
        id: uid(), title: 'Example: follow-up email', key: 'Alt+Digit1',
        body: 'Write a follow-up email to {{Customer name}} about {{Topic}}.\n\nTone: {{Tone: friendly | formal | direct}}\nLength: {{Length = under 150 words}}\n\nEnd with one clear next step for {{Customer name}}.',
      }],
    }],
  });

  let lib = null, voices = [], voiceId = null;
  let view = 'closed';            // closed | browse | fill | edit | voice | past | ai | chat
  let folderId = null, promptId = null;
  let fill = null;                // { prompt, voice, values } the prompt being filled in, and who it is for
  let edit = null;                // the prompt being edited
  let voiceEdit = null;           // the voice being edited
  let past = null;                // { id, list, at } earlier versions being looked at
  let ai = null;                  // what is being asked of Claude. It stays when the library closes, so nothing typed is lost
  const talks = { prompt: null, library: null };      // the two chats. They stay when the library closes, too
  let chatting = null;            // which of them is on screen
  let aiReady = null;             // { ready, model, agreed }: whether a key is saved, which Claude is used, and whether the person said yes to sending things to it
  let menu = null;                // the open voice menu
  let capture = null;             // { target, done } while waiting for a new shortcut
  const typed = new Map();        // answers kept per prompt and voice until they are inserted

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
    if (Array.isArray(got.library?.folders)) lib = PLData.cleanLibrary(got.library);
    voices = got.voices ?? voices;
    if ('voiceId' in got) voiceId = got.voiceId;
  }
  const ready = chrome.storage.local.get(['library', 'voices', 'voiceId']).then(async (got) => {
    take(got);
    if (!lib) { lib = starter(); await write({ library: lib, welcome: true }); }      // `welcome` stays until the person has agreed that what they write is kept here
  });
  chrome.storage.onChanged.addListener((c, area) => {
    if (area !== 'local' || c.savedBy?.newValue?.startsWith(`${tab}:`)) return;    // our own save coming back
    const got = {};
    for (const k of ['library', 'voices', 'voiceId']) if (c[k] && 'newValue' in c[k]) got[k] = c[k].newValue;
    if (!Object.keys(got).length || !lib) return;
    take(got);
    refresh();
  });
  // A tab that was asleep or came back with the Back button may have missed changes from another tab.
  async function catchUp() {
    await ready;
    const before = saves;
    try {
      const got = await chrome.storage.local.get(['library', 'voices', 'voiceId']);
      if (saves !== before || JSON.stringify([got.library ? PLData.cleanLibrary(got.library) : lib, got.voices ?? voices, got.voiceId ?? null]) === JSON.stringify([lib, voices, voiceId])) return;
      take(got);
      refresh();
    } catch { /* The extension was updated. Saving will say so. */ }
  }
  addEventListener('pageshow', (e) => e.persisted && catchUp());
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { catchUp(); if (view === 'ai' || view === 'chat') checkReady(); } });
  let missed = false;
  // Redraws what another tab may have changed, and leaves alone anything being typed.
  function refresh() {
    if (capture || answer || root.querySelector('.rename')) { missed = true; return; }
    missed = false;
    const open = !!menu, at = root.activeElement?.dataset?.voice;
    if (view === 'chat' && chatting === 'library') keepPlace(render);
    else if (view === 'browse' || picking()) { render(); if (open) openMenu(); }
    else if (open) { closeMenu(); openMenu(); }
    if (at && (open || picking())) [...root.querySelectorAll('.vpick')].find((b) => b.dataset.voice === at)?.focus();
  }
  // Warns before a refresh or a closed tab loses unsaved typing.
  addEventListener('beforeunload', (e) => { if ((view === 'edit' && isDirty()) || (view === 'voice' && voiceDirty()) || aiWaiting() || chatWaiting()) e.preventDefault(); });

  const voiceOf = (id) => voices.find((v) => v.id === id) ?? null;
  const folderOf = (id) => lib.folders.find((f) => f.prompts.some((p) => p.id === id));
  const promptOf = (id) => folderOf(id)?.prompts.find((p) => p.id === id);
  const currentFolder = () => lib.folders.find((f) => f.id === folderId) ?? lib.folders[0] ?? null;
  const allPrompts = () => lib.folders.flatMap((f) => f.prompts);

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
    if (combo === MENU_KEY) return `${comboLabel(combo)} opens the voice menu.`;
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
    dialog,.toast{--bg:#fff;--rail:#f3f5f5;--ink:#17262b;--soft:#5a6b71;--line:#d9e0e2;--hover:#e8eeef;--main:#1f5566;--on:#fff;--mark:#ffe3a1;--markink:#3d2a00;--bad:#a92f1e;--danger:#b3321f;--ondanger:#fff;--tint:#eaf3f5;--edge:#86949a;--add:#d2f0dc;--cutbg:#fbe3df;--cut:#8f2415;color-scheme:light;font:15px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif;color:var(--ink)}
    .dark{--bg:#1d2527;--rail:#171d1f;--ink:#e9eff0;--soft:#a0b0b5;--line:#364246;--hover:#2a3538;--main:#8ccadb;--on:#0d2229;--mark:#6b5115;--markink:#ffedc2;--bad:#ff9d8c;--danger:#ff9d8c;--ondanger:#3a0d05;--tint:#22363c;--edge:#6b7a7f;--add:#1f4a33;--cutbg:#4a2621;--cut:#ffb4a6;color-scheme:dark}
    dialog{width:min(900px,calc(100vw - 32px));height:min(620px,calc(100vh - 48px));padding:0;border:1px solid var(--line);border-radius:14px;background:var(--bg);box-shadow:0 24px 70px #0006;overflow:hidden}
    .frame{display:flex;flex-direction:column;height:100%}.frame>*{flex:none}.frame>.main-area{flex:1 1 0;min-height:0;overflow:hidden}.frame>.edit.main-area{overflow:auto}
    .top{position:relative;display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px;padding:9px 16px 9px 10px;border-bottom:1px solid var(--line)}
    .top .brand{margin-left:auto;color:var(--soft);font-size:13px;font-weight:600}
    .top h2{margin-left:10px;line-height:36px}
    .top .settings{padding:4px 10px;font-size:14px}
    .top .note{color:var(--soft);font-size:13px}
    .voice{display:inline-flex;align-items:center;gap:9px;max-width:min(520px,100%);padding:6px 8px 6px 11px}
    .voice span{color:var(--soft);font-size:13px}
    .voice strong{overflow:hidden;text-overflow:ellipsis;font-weight:650}
    .rail .cap{margin:10px 8px 2px;color:var(--soft);font-size:13px}
    .voice.has{border-color:var(--main);background:var(--tint)}
    .voice.none strong{font-weight:400}
    .voice i{width:0;height:0;border:5px solid transparent;border-top-color:var(--soft);margin-top:5px}
    .menu{position:absolute;z-index:5;top:calc(100% - 4px);left:10px;width:min(440px,calc(100% - 20px));max-height:min(420px,60vh);overflow:auto;padding:6px;border:1px solid var(--line);border-radius:12px;background:var(--bg);box-shadow:0 16px 44px #0005}
    .menu p{margin:8px 10px 10px;color:var(--soft);font-size:14px}
    .vrow{display:flex;align-items:center;border-radius:9px}.vrow:hover,.vrow:focus-within{background:var(--hover)}
    .vpick{flex:1;display:flex;align-items:center;gap:12px;border-color:transparent;text-align:left;padding:8px;white-space:normal}
    .vpick:hover{background:transparent}.vpick .name{flex:1;overflow-wrap:anywhere}
    .vpick small{color:var(--soft);font-size:13px}
    .vrow.on .name{font-weight:650}
    .extra{border-top:1px solid var(--line);margin-top:6px;padding-top:6px}.extra .vpick{width:100%;color:var(--soft)}.extra .vpick:hover{background:var(--hover)}
    .pick{margin:0;color:var(--soft)}
    .modes{display:inline-flex;border:1px solid var(--edge);border-radius:9px;padding:2px;gap:2px}.modes button{border-color:transparent;padding:4px 12px;font-size:14px}.modes .on{background:var(--main);color:var(--on);font-weight:600}
    .aiform{display:flex;flex-direction:column;gap:14px;padding:16px 20px}.aiform textarea{display:block;resize:none}.aiform .grow{flex:1;display:flex;flex-direction:column;min-height:150px}.aiform .grow textarea{flex:1;min-height:110px;font-size:15px;line-height:1.5}
    .kindrow{display:grid;grid-template-columns:220px minmax(0,1fr);gap:4px 14px;align-items:end}.kindrow p{margin:0 0 9px;color:var(--soft);font-size:14px}
    .aiform .small{color:var(--soft);font-size:13px;margin:0}.pickrow{display:flex;gap:10px;align-items:center;flex-wrap:wrap}.pickrow select{width:auto;max-width:280px;margin:0;font-size:14px;padding:6px 8px}.pickrow button{font-size:14px;padding:5px 10px}
    .notice small{display:block;color:var(--soft);margin-top:3px}.notice button.main,.notice button.main:hover{background:var(--main)}.foot .faded{opacity:.55}
    .notice{border:1px solid var(--main);background:var(--tint);border-radius:10px;padding:10px 14px;font-size:14px;display:flex;flex-wrap:wrap;gap:6px 12px;align-items:center}.notice p{margin:0;flex:1 1 260px;overflow-wrap:anywhere}.notice.wrong{border-color:var(--bad)}.notice .warn{color:var(--bad);flex-basis:100%}.notice button{font-size:14px;padding:5px 10px;background:var(--bg)}.notice button:hover{background:var(--hover)}
    .working{flex:1;min-height:0;display:flex;flex-direction:column;gap:12px}.working .state{display:flex;align-items:center;gap:12px;font-weight:600}.working .live{flex:1;min-height:0;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;font-size:14px;line-height:1.55;background:var(--rail);border:1px solid var(--line);border-radius:10px;padding:14px 16px}.working .live:empty{visibility:hidden}
    .dot{width:12px;height:12px;border-radius:50%;background:var(--main)}@media(prefers-reduced-motion:no-preference){.dot{animation:beat 1.4s ease-in-out infinite}@keyframes beat{50%{opacity:.6;transform:scale(.7)}}}
    .chat{display:flex;flex-direction:column}.chat.split{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.15fr)}.talk{display:flex;flex-direction:column;min-height:0;flex:1}
    .log{flex:1;min-height:0;overflow:auto;padding:16px 20px;display:flex;flex-direction:column;gap:12px}.log>*{flex:none}
    .turn{max-width:min(560px,92%);white-space:pre-wrap;overflow-wrap:anywhere;font-size:15px}.turn.person{align-self:flex-end;background:var(--hover);border-radius:12px;padding:8px 13px}.turn.note{color:var(--soft);font-size:14px}
    .say{display:flex;gap:10px;align-items:flex-end;padding:12px 16px;border-top:1px solid var(--line)}.say textarea{margin:0;field-sizing:content;min-height:42px;max-height:130px;resize:none}.say button{padding:9px 14px;flex:none}
    .ideas{display:flex;flex-wrap:wrap;gap:8px}.ideas button{font-size:14px;color:var(--soft)}
    .offer{border:1px solid var(--main);border-radius:12px;padding:12px 14px;display:flex;flex-direction:column;gap:8px}.offer label{display:flex;gap:10px;align-items:flex-start;font-weight:400;font-size:15px;overflow-wrap:anywhere}.offer input{width:18px;height:18px;flex:none;margin:2px 0 0;padding:0;accent-color:var(--main)}.offer .why{color:var(--soft);font-size:13px;margin:0 0 0 28px}.offer .del b{color:var(--bad)}.offer details{margin-left:28px;font-size:14px}.offer summary{cursor:pointer;color:var(--main)}.offer pre{white-space:pre-wrap;overflow-wrap:anywhere;font:inherit;background:var(--rail);border-radius:8px;padding:10px 12px;margin:6px 0 0;max-height:220px;overflow:auto}.talk>.acts{display:flex;flex-wrap:wrap;gap:8px;padding:10px 16px;border-top:1px solid var(--line);background:var(--tint)}.talk>.acts button:not(.main){background:var(--bg)}
    .found{display:flex;flex-direction:column}.sidehead{display:flex;align-items:center;gap:10px;padding:10px 14px 4px 20px;min-height:46px}.side .sidehead h3{flex:1;padding:0}.sidehead button{font-size:13px;padding:4px 10px}.side .lostnote{margin:0;padding:0 20px 8px;color:var(--soft);font-size:13px}
    ins{background:var(--add);color:inherit;text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:2px;border-radius:3px}del{background:var(--cutbg);color:var(--cut);border-radius:3px;margin-right:3px}
    .samplerow{display:flex;flex-wrap:wrap;gap:8px 12px;align-items:center}.samplerow label{flex:1}.notice .samplenote{flex-basis:100%}.samplerow button{font-size:14px;padding:6px 12px}.samplerow .state{display:flex;gap:10px;align-items:center;font-weight:600;font-size:14px}
    .two{display:grid;grid-template-columns:1fr 1fr;gap:14px 16px}
    .edit.voiceform{gap:14px}.edit.voiceform textarea{flex:none;min-height:42px;margin-top:5px;field-sizing:content;max-height:170px}.edit.voiceform textarea.tall{min-height:130px;max-height:260px}
    label small{font-weight:400;color:var(--soft);font-size:13px}
    .edit.voiceform small{font-weight:400;color:var(--soft);font-size:13px}
    .oldtext{flex:1;overflow:auto;padding:4px 20px 18px;white-space:pre-wrap;overflow-wrap:anywhere;font-size:14px;line-height:1.55}
    dialog::backdrop{background:#0b151855}
    button,input,textarea,select{font:inherit;color:inherit}
    button{cursor:pointer;border:1px solid var(--line);background:transparent;border-radius:8px;padding:6px 12px;white-space:nowrap}
    button:hover{background:var(--hover)}
    button.main{background:var(--main);border-color:var(--main);color:var(--on);font-weight:600}
    button.main:hover{filter:brightness(1.08)}
    button.plain{border-color:transparent;color:var(--soft)}
    button.bad{color:var(--bad)}
    :focus-visible{outline:2px solid var(--main);outline-offset:1px}
    kbd{font:600 12px/1 ui-monospace,SFMono-Regular,Consolas,monospace;display:inline-grid;place-items:center;min-width:24px;height:24px;padding:0 6px;border:1px solid var(--line);border-bottom-width:2px;border-radius:6px;background:var(--bg);color:var(--ink);white-space:nowrap}
    h2{font-size:18px;line-height:1.25;margin:0;font-weight:650;overflow-wrap:anywhere}
    .foot{display:flex;flex-wrap:wrap;gap:4px 14px;align-items:center;padding:8px 16px;border-top:1px solid var(--line);color:var(--soft);font-size:13px}
    .foot span{display:inline-flex;gap:6px;align-items:center}.push{margin-left:auto}
    .foot button{padding:3px 8px;font-size:13px}
    .foot .hint{display:inline-flex;gap:7px;align-items:center;border-color:transparent;padding:4px 8px 4px 5px;margin-left:-5px}
    .foot .hint:hover{color:var(--ink)}.foot .hint:active kbd{border-bottom-width:1px;transform:translateY(1px)}
    .ask{width:min(400px,calc(100vw - 32px));height:fit-content;padding:22px 22px 18px;border-radius:14px;box-shadow:0 18px 60px #0007}
    .ask::backdrop{background:#0b151899}
    .ask p{margin:8px 0 20px;color:var(--soft);overflow-wrap:anywhere;white-space:pre-line;max-height:min(60vh,calc(100vh - 220px));overflow:auto}
    .ask p:focus{outline:none}
    .ask .acts{display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap}
    .ask .acts button{padding:8px 14px;display:inline-flex;gap:8px;align-items:center}
    .ask .danger{background:var(--danger);border-color:var(--danger);color:var(--ondanger);font-weight:600}
    .ask .danger:hover{background:var(--danger);filter:brightness(1.1)}
    .ask .acts button:focus{outline:2px solid var(--main);outline-offset:2px}.ask .acts .danger:focus{outline-color:var(--danger)}
    @media(prefers-reduced-motion:no-preference){.ask[open]{animation:pop .13s ease-out}@keyframes pop{from{opacity:0;transform:scale(.97)}}}
    .browse{display:grid;grid-template-columns:230px minmax(0,1fr);min-height:0}
    .rail{background:var(--rail);border-right:1px solid var(--line);padding:12px 8px;overflow:auto;display:flex;flex-direction:column;gap:2px}
    .rail button{display:flex;align-items:center;gap:10px;width:100%;text-align:left;border-color:transparent;padding:7px 8px}
    .rail .name{flex:1;overflow:hidden;text-overflow:ellipsis}
    .rail .on{background:var(--main);color:var(--on)}
    .count{font-size:13px;opacity:.75}
    .drop{box-shadow:inset 0 0 0 2px var(--main)}
    .pane{display:flex;flex-direction:column;min-height:0}
    .bar{display:flex;flex-wrap:wrap;align-items:center;gap:6px;padding:14px 16px 10px 20px}.bar h2{flex:1 1 120px}.makes .held{border-color:var(--main);background:var(--tint);font-weight:600}.makes{flex:1 0 100%;display:flex;flex-wrap:wrap;gap:8px;margin-top:4px}
    .list{overflow:auto;padding:4px 12px 12px;flex:1}
    .row{display:flex;align-items:center;gap:4px;border-radius:9px}
    .row.sel{background:var(--hover)}
    .row .use{flex:1;display:flex;align-items:center;gap:12px;border-color:transparent;text-align:left;padding:9px 8px;white-space:normal}
    .row .use:hover{background:transparent}.row:hover{background:var(--hover)}
    .row .title{flex:1;overflow-wrap:anywhere}
    .row small{color:var(--soft);font-size:13px;white-space:nowrap}
    .above{box-shadow:0 -2px 0 var(--main)}
    .empty{padding:36px 20px;color:var(--soft);text-align:center}.empty button{margin-top:12px}
    .fill{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.15fr);min-height:0}
    .form{padding:18px 20px;overflow:auto;display:flex;flex-direction:column;gap:14px}
    label,.lbl{display:block;font-weight:600;font-size:14px}
    input,textarea,select{width:100%;font-weight:400;font-size:16px;margin-top:5px;padding:8px 10px;border:1px solid var(--edge);border-radius:8px;background:var(--bg);color:var(--ink)}
    ::placeholder{color:var(--soft);opacity:1}
    .form textarea{field-sizing:content;min-height:42px;max-height:180px;resize:none;display:block}
    .side{display:flex;flex-direction:column;min-height:0;background:var(--rail);border-left:1px solid var(--line)}.side h3{margin:0;padding:18px 20px 8px;font-size:13px;font-weight:600;color:var(--soft)}
    .preview{flex:1;min-height:0;background:linear-gradient(var(--rail) 40%,transparent) top/100% 36px,linear-gradient(transparent,var(--rail) 60%) bottom/100% 36px,linear-gradient(#0003,transparent) top/100% 10px,linear-gradient(transparent,#0003) bottom/100% 10px,var(--rail);background-repeat:no-repeat;background-attachment:local,local,scroll,scroll;padding:4px 20px 18px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;font-size:14px;line-height:1.55}
    mark{background:var(--mark);color:var(--markink);border-radius:4px;padding:0 3px}
    mark.blank{background:transparent;color:var(--soft);outline:1px dashed var(--soft);outline-offset:-1px}
    mark.now{outline:2px solid var(--main);outline-offset:0}
    .edit{display:flex;flex-direction:column;gap:12px;padding:18px 20px;min-height:0;overflow:auto}
    .three{display:grid;grid-template-columns:2fr 1.2fr 1.2fr;gap:12px;align-items:end}
    .three .keybtn{width:100%;margin-top:5px;padding:8px 10px;font-size:16px;font-weight:400;border-color:var(--edge)}
    .three input,.three select,.three .keybtn{height:42px}
    .lblrow{display:flex;justify-content:space-between;align-items:baseline}.lblrow button{padding:0 4px;border:0;color:var(--soft);font-size:13px;text-decoration:underline}
    .listen{border-color:var(--main);box-shadow:0 0 0 1px var(--main)}
    .edit textarea{flex:1;min-height:170px;resize:none;margin:0;font-size:15px;line-height:1.5}
    .tools{display:flex;flex-wrap:wrap;gap:8px;align-items:center;font-size:13px;color:var(--soft)}
    .tools h2{color:var(--ink)}
    .tools button{font-size:14px;padding:5px 10px;color:var(--ink)}
    .err{color:var(--bad);font-size:14px;margin:0}
    .toast{position:fixed;inset:auto auto 28px 50%;transform:translateX(-50%);margin:0;padding:10px 16px;border:1px solid var(--line);border-radius:10px;background:var(--ink);color:var(--bg);box-shadow:0 8px 30px #0005;max-width:min(520px,90vw)}
    .toast:popover-open{display:flex;gap:14px;align-items:center}
    .toast button{color:inherit;border-color:currentColor;padding:3px 10px}.toast button:hover{background:transparent;text-decoration:underline}
    @media(max-width:640px){.typing{display:none!important}.browse,.fill{grid-template-columns:minmax(0,1fr);grid-template-rows:auto minmax(0,1fr)}.rail{flex-direction:row;border-right:0}.rail button{width:auto}.side{border-left:0;border-top:1px solid var(--line)}.fill{grid-template-rows:minmax(0,1.4fr) minmax(0,1fr)}.three,.two,.kindrow{grid-template-columns:minmax(0,1fr)}.chat.split{grid-template-columns:minmax(0,1fr);grid-template-rows:minmax(0,1.2fr) minmax(0,1fr)}}
  `);
  root.adoptedStyleSheets = [sheet];

  let toastTimer;
  function toast(message, action) {
    mount();
    toastEl.replaceChildren(message, ...(action ? [btn(action.label, () => { toastEl.hidePopover(); action.run(); })] : []));
    if (toastEl.matches(':popover-open')) toastEl.hidePopover();
    // Inside the library while it is open, because everything outside it can't be clicked then.
    (dialog.open ? dialog : root).append(toastEl);
    toastEl.showPopover();
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.matches(':popover-open') && toastEl.hidePopover(), action ? 8000 : 4500);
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
  function ask({ title, more, yes, no = 'Cancel', look = 'danger', first = 'no' }) {
    return new Promise((done) => {
      const back = root.activeElement;
      answer = (ok) => { answer = null; askBox.close(); if (!ok) back?.focus?.(); done(ok); if (missed) setTimeout(refresh, 0); };
      const safe = btn(no, () => answer?.(false)), go = btn(yes, () => answer?.(true), look);
      safe.append(cap('Esc'));
      askBox.replaceChildren(h('h2', { id: 'pl-ask' }, title), h('p', { id: 'pl-ask-more', tabIndex: more.length > 500 ? 0 : -1 }, more), h('div', { className: 'acts' }, safe, go));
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
  async function open(next = 'browse') {
    await ready;
    mount();
    view = next;
    if (!dialog.open) { dialog.showModal(); catchUp(); }
    render();
    if (!answer) welcome();
  }
  // The first time, before anything the person writes is kept. Someone who already had a library is never asked.
  async function welcome() {
    let asked;
    try { asked = (await chrome.storage.local.get('welcome')).welcome; } catch { return; }
    if (!asked || answer || view === 'closed') return;
    const ok = await ask({ title: 'Your prompts stay in this browser', look: 'main', first: 'text', yes: 'I agree, start', no: 'Not now', more: "Prompts Handled keeps what you save here, so you can use it again:\n\n\u2022 Your prompts and their earlier versions\n\u2022 Your customer voices: names, websites and writing samples\n\nIt's kept in this browser on this computer, and we never receive it. The buttons that use Claude are optional. They send some of it to Anthropic, and show you what before the first time.\n\nRemoving the extension erases it all, so click Back up now and then." });
    if (!ok) return close();
    if (view !== 'closed') render();      // puts the cursor back where it belongs
    try { await chrome.storage.local.remove('welcome'); } catch { toast('Refresh this page and try again.'); }
  }
  const held = new Set();         // keys pressed in the library and not let go yet
  let closedBy = null, closedAt = -1e9;
  let drawn = 'closed', carried = new Set();       // keys still down from the screen before this one
  function close() {
    answer?.(false);
    if (view !== 'closed') { closedBy = [...held].at(-1) ?? null; closedAt = performance.now(); }
    if (view === 'voice') voiceEdit?.run?.stop();
    if (view === 'edit') dropChat(edit);
    view = drawn = 'closed'; capture = null; edit = null; voiceEdit = null; past = null; menu = null;
    if (dialog.open) dialog.close();
  }
  // This arrives a moment late, so ignore it when the library has already been opened again.
  dialog.addEventListener('close', () => { if (!dialog.open && view !== 'closed') close(); });
  dialog.addEventListener('mousedown', (e) => {
    const r = dialog.getBoundingClientRect();
    const outside = e.target === dialog && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom);
    if (outside) leave(close);
    else if (menu && !e.composedPath().some((n) => n === menu || n.classList?.contains('voice'))) closeMenu(false);
  });

  const slot = (id, voice) => `${id}|${voice?.id ?? ''}`;
  // Each draft remembers the name and website it was typed for. If the voice has changed since, those two answers are dropped.
  const stampOf = (voice) => JSON.stringify([voice?.name, voice?.site]);
  const dropDetails = (answers) => { for (const name of ['customer name', 'client name', 'website']) delete answers[name]; return answers; };
  function draftOf(prompt, voice) {
    const kept = typed.get(slot(prompt.id, voice));
    if (!kept) return {};
    return kept.stamp === stampOf(voice) ? { ...kept.answers } : dropDetails({ ...kept.answers });
  }
  const keepDraft = (prompt, voice, answers) => typed.set(slot(prompt.id, voice), { answers, stamp: stampOf(voice) });
  async function use(prompt) {
    if (!PLVars.list(prompt.body).length) { close(); send(prompt.body); return; }
    promptId = prompt.id; folderId = folderOf(prompt.id)?.id ?? folderId;
    startFill(prompt, voiceOf(voiceId));
    await open('fill');
  }
  // The voice is fixed when a prompt is opened, so a change in another tab can't swap the customer under you.
  function startFill(prompt, voice, moved = {}) {
    const draft = draftOf(prompt, voice);
    // `now` lists the boxes typed in since this prompt was opened. `draft` is what was there before.
    fill = { prompt, voice, draft, now: new Set(Object.keys(moved)), values: Object.assign(Object.create(null), draft, moved) };
    keepDraft(prompt, voice, fill.values);
  }
  // Words typed just now move along to the right customer, unless that customer already has a draft in that box: then each keeps its own.
  function switchFill(voice) {
    if (voice?.id === fill.voice?.id) return;
    const theirs = draftOf(fill.prompt, voice), moved = {}, left = { ...fill.draft };
    for (const v of PLVars.list(fill.prompt.body)) {
      if (PLData.fromVoice(v) || !fill.now.has(v.key)) continue;
      (theirs[v.key] ? left : moved)[v.key] = fill.values[v.key];
    }
    keepDraft(fill.prompt, fill.voice, left);
    startFill(fill.prompt, voice, moved);
  }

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
      setTimeout(() => done('failed'), 4000);
      document.dispatchEvent(new CustomEvent('prompt-library:insert', { detail: JSON.stringify({ id, text }) }));
    });
    if (result === 'ok') return true;
    const paste = isMac ? 'Cmd+V' : 'Ctrl+V';
    try {
      await navigator.clipboard.writeText(text);
      toast(result === 'no-box' ? `No message box here, so your prompt was copied. Open a chat and press ${paste}.` : `Claude's message box didn't take the prompt, so it was copied. Clear the box and press ${paste}.`);
    } catch { toast('The prompt could not be inserted or copied. Refresh this page and try again.'); }
    return false;
  }

  // ---------- views ----------
  function render() {
    const draw = { browse: drawBrowse, fill: drawFill, edit: drawEdit, voice: drawVoice, past: drawPast, ai: drawAi, chat: drawChat }[view];
    menu = null;
    if (view !== drawn) { drawn = view; carried = new Set(held); }
    if (capture && { open: 'browse', prompt: 'edit', voice: 'voice' }[capture.target] !== view) capture = null;
    if (draw) frame.replaceChildren(...draw());
    if (view === 'browse') (root.querySelector('.row.sel .use') ?? root.querySelector('.rail .on') ?? root.querySelector('button'))?.focus();
    if (view === 'fill') { if (picking()) root.querySelector('.vpick')?.focus(); else if (fieldsNow().length) focusField(Math.max(0, fieldsNow().findIndex((f) => !f.dataset.filled))); else root.querySelector('.foot .main')?.focus(); }
    if (view === 'edit') {
      const first = root.getElementById(edit.title ? 'pl-body' : 'pl-title');
      first.focus();
      if (edit.ai) { first.setSelectionRange(0, 0); first.scrollTop = 0; }
    }
    if (view === 'voice') root.getElementById('pl-voice-name').focus();
    if (view === 'past') root.querySelector('.rail .on')?.focus();
    if (view === 'ai' || view === 'chat') (root.querySelector('[data-first]') ?? root.querySelector('.foot button'))?.focus();
  }

  // ---------- voices ----------
  function voiceRows(current) {
    return voices.map((v, i) => {
      const b = btn('', () => pickVoice(v.id), 'vpick', { 'aria-current': v.id === current?.id ? 'true' : null });
      b.append(PROMPT_KEYS[i] ? cap(PROMPT_KEYS[i].toUpperCase()) : h('span', { style: 'width:24px' }), h('span', { className: 'name' }, v.name),
        v.id === current?.id ? h('small', {}, 'selected') : '', v.key ? cap(comboLabel(v.key)) : '');
      b.dataset.voice = v.id;
      return h('div', { className: `vrow${v.id === current?.id ? ' on' : ''}` }, b, btn('Edit', () => startVoice(v), 'plain', { 'aria-label': `Edit the voice for ${v.name}` }));
    });
  }
  const shownVoice = () => (view === 'fill' ? fill.voice : voiceOf(voiceId));
  function topBar(note, used = true) {
    const v = shownVoice();
    const b = btn('', () => (menu ? closeMenu() : openMenu()), `voice ${!v ? 'none' : used ? 'has' : ''}`, { 'aria-haspopup': 'true', 'aria-expanded': 'false', title: 'Switch voice' });
    b.append(h('span', {}, 'Voice'), h('strong', {}, v?.name ?? 'None selected'), h('i'), cap(comboLabel(MENU_KEY)));
    return h('div', { className: 'top' }, b, note && h('span', { className: 'note' }, note), h('span', { className: 'brand' }, 'Prompts Handled'), view === 'browse' && btn('Settings', openSettings, 'settings'));
  }
  let menuBack = null, footBack = null;
  function openMenu() {
    const naming = root.querySelector('.rename');
    if (naming) { finishRename(folderId, naming); setTimeout(() => { if (view === 'browse' && !menu) openMenu(); }, 200); return; }
    const v = shownVoice();
    menuBack = root.activeElement;
    menu = h('div', { className: 'menu', role: 'group', 'aria-label': 'Voices' },
      voices.length ? voiceRows(v) : h('p', {}, 'Make one voice for each customer: who they are, their tone and samples of their writing. Your prompts then fill in for whoever you pick.'),
      h('div', { className: voices.length ? 'extra' : '' }, v && btn('No voice', () => pickVoice(null), 'vpick'), btn('+ New voice', () => startVoice(null), voices.length ? 'vpick' : 'vpick main')));
    root.querySelector('.top').append(menu);
    footBack = root.querySelector('.foot');
    footBack.replaceWith(h('div', { className: 'foot' }, hint('Esc', 'Close menu', () => closeMenu()), voices.length ? h('span', {}, cap('A'), '-', cap('Z'), 'pick a voice') : ''));
    root.querySelector('.voice').setAttribute('aria-expanded', 'true');
    (menu.querySelector('.on .vpick') ?? menu.querySelector('.vpick')).focus();
  }
  function closeMenu(focus = true) {
    if (menu) root.querySelector('.foot').replaceWith(footBack);
    menu?.remove(); menu = null;
    root.querySelector('.voice')?.setAttribute('aria-expanded', 'false');
    if (focus) (menuBack?.isConnected ? menuBack : root.querySelector('.voice'))?.focus();
  }
  function pickVoice(id) {
    if (id && !voiceOf(id)) { toast('That voice was deleted in another tab.'); return refresh(); }
    const same = id === (shownVoice()?.id ?? null) && view === 'fill';
    voiceId = id;
    write({ voiceId });
    if (view === 'closed') return toast(id ? `Voice switched to ${voiceOf(id).name}` : 'No voice selected');
    if (same && menu) return closeMenu();
    if (view === 'fill') switchFill(voiceOf(id));
    render();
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
  // The Shortcut box in both editors. `item.key` holds the shortcut.
  function shortcutBox(target, item) {
    const label = item.key ? comboLabel(item.key) : 'none';
    return h('div', { className: 'lbl' }, h('div', { className: 'lblrow' }, 'Shortcut', item.key && btn('Clear', () => { item.key = null; render(); }, '', { 'aria-label': 'Clear shortcut' })),
      listenBtn(target, item.key ? label : 'None. Click to set', `Shortcut: ${label}`, 'keybtn', (combo) => { item.key = combo; render(); }));
  }

  function startVoice(v) {
    const data = Object.fromEntries(PLData.VOICE_FIELDS.map(([k]) => [k, v?.[k] ?? '']));
    data.key = v?.key ?? null;
    voiceEdit = { id: v?.id ?? null, data, before: JSON.stringify(data), back: view === 'fill' ? 'fill' : 'browse', error: '' };
    view = 'voice';
    render();
    checkReady();
  }
  const voiceDirty = () => voiceEdit && voiceEdit.before !== JSON.stringify(voiceEdit.data);
  const fromVoiceForm = () => { voiceEdit?.run?.stop(); view = voiceEdit?.back === 'fill' && fill ? 'fill' : 'browse'; voiceEdit = null; render(); };

  function drawVoice() {
    const { data } = voiceEdit;
    const box = (k, label, note, more = {}) => h('label', {}, label, note && h('small', {}, ` ${note}`),
      h(more.line ? 'input' : 'textarea', { id: `pl-voice-${k}`, className: more.tall ? 'tall' : '', rows: more.line ? null : 1, value: data[k], placeholder: more.eg ?? '', on: { input: (e) => { data[k] = e.target.value; } } }));
    return [h('div', { className: 'edit voiceform main-area' },
      h('h2', {}, voiceEdit.id ? `Voice for ${JSON.parse(voiceEdit.before).name}` : 'New voice'),
      voiceEdit.error && h('p', { className: 'err', role: 'alert' }, voiceEdit.error),
      draftNote(),
      h('div', { className: 'three' }, box('name', 'Customer name', '', { line: true }), box('site', 'Website', '', { line: true }), shortcutBox('voice', data)),
      h('div', { className: 'two' }, box('does', 'What they do'), box('sells', 'Who they sell to')),
      box('tone', 'Tone', '', { eg: 'For example: friendly, plain, a little dry' }),
      h('div', { className: 'two' }, box('use', 'Words to use'), box('avoid', 'Words to avoid')),
      h('div', {}, h('div', { className: 'samplerow' }, h('label', { htmlFor: 'pl-voice-samples' }, 'Writing samples'),
        voiceEdit.run ? [h('span', { className: 'state', role: 'status' }, h('span', { className: 'dot' }), h('span', { className: 'doing' }, doingText(voiceEdit))), btn('Stop', () => { voiceEdit.run.stop(); voiceEdit.run = null; keepPlace(render); }, '', { id: 'pl-draft' })]
          : btn('Fill in the empty boxes with Claude', draftVoice, '', { id: 'pl-draft' })),
        h('small', {}, 'Paste emails, posts or web text that sounds like them. The button sends these samples to Claude, using your API key.'),
        h('textarea', { id: 'pl-voice-samples', className: 'tall', value: data.samples, on: { input: (e) => { data.samples = e.target.value; } } }))),
    h('div', { className: 'foot' }, hint('Esc', 'Back', () => leave(fromVoiceForm)),
      h('span', { className: 'push' }, voiceEdit.id && btn('Delete voice', deleteVoice, 'plain bad'), btn(`Save voice (${isMac ? 'Cmd' : 'Ctrl'}+S)`, saveVoice, 'main')))];
  }
  // Claude reads the pasted samples and fills in the boxes that are still empty. Nothing already written is replaced.
  const DRAFTED = ['does', 'sells', 'tone', 'use', 'avoid'];
  const LONG_SAMPLES = 1500;      // samples go into every prompt that uses the voice, so long ones are cut down to the best pieces
  const labelOf = (k) => PLData.VOICE_FIELDS.find(([x]) => x === k)[1];
  function draftVoice() {
    const mine = voiceEdit, { data } = mine, text = data.samples.trim(), seen = () => view === 'voice' && voiceEdit === mine;
    if (mine.run) return;
    const wrong = (message) => { mine.trouble = { message }; keepPlace(render); };      // an earlier draft keeps its Undo
    if (text.length < 80) return wrong('Paste some of their writing in the Writing samples box first. A few paragraphs work best.');
    if (text.length > AI_MAX) return wrong(tooLong(text));
    if (!DRAFTED.some((k) => !data[k].trim())) return wrong('Every box already has something in it. Clear the ones you want Claude to fill in.');
    if (!agreedFirst(() => { if (seen()) draftVoice(); })) return;
    Object.assign(mine, { trouble: null, other: null, text: '', since: Date.now() });
    mine.run = askClaude({ mode: 'voice', text }, {
      tick() { if (seen()) showDoing(mine); },
      failed(error) { mine.run = null; mine.trouble = error; if (seen()) keepPlace(render); },
      done(a) {
        mine.run = null;
        // Another customer's details are never put in by themselves.
        if (PLData.compareBusiness(data.name, data.site, a.name, a.site) === 'other') mine.other = a; else applyDraft(mine, a, text);
        if (seen()) keepPlace(render);
      },
    });
    keepPlace(render);
  }
  function applyDraft(mine, a, text) {
    const { data } = mine, was = { ...mine.drafted?.was }, filled = new Set(mine.drafted?.filled);
    mine.other = null;
    for (const k of ['name', 'site', ...DRAFTED]) if (!data[k].trim() && a[k]) { was[k] = [was[k]?.[0] ?? data[k], a[k]]; data[k] = a[k]; filled.add(labelOf(k)); }
    const best = a.best.join('\n\n');
    mine.drafted = { was, filled: [...filled], note: a.note, maybe: PLData.compareBusiness(data.name, data.site, a.name, a.site) === 'maybe' ? a.name : null,
      best: text.length > LONG_SAMPLES && best && best.length < text.length ? { text: best, n: a.best.length } : null, all: mine.drafted?.all ?? null, short: mine.drafted?.short ?? null };      // all: the samples before they were shortened to `short`
  }
  function undoDraft() {
    const { was, all, short } = voiceEdit.drafted, { data } = voiceEdit, added = all != null && data.samples.trim() !== short.trim();
    for (const [k, [old, put]] of Object.entries(was)) if (voiceEdit.data[k] === put) voiceEdit.data[k] = old;      // boxes edited since then stay
    if (all != null && !added) data.samples = all;
    voiceEdit.drafted = added ? { was: {}, filled: [], note: 'Your samples were changed since, so they were left as they are.', maybe: null, best: null, all, short } : null;
    keepPlace(render);
  }
  // Long samples are only cut down when the person asks for it, and all of them can be put back.
  function shortenSamples() { const d = voiceEdit.drafted; d.all ??= voiceEdit.data.samples; voiceEdit.data.samples = d.short = d.best.text; keepPlace(render); }
  async function allSamples() {
    const mine = voiceEdit, d = mine.drafted;
    if (mine.data.samples.trim() !== d.short.trim() && !await ask({ title: 'Put all your samples back?', more: 'They will replace what is in the samples box now, including anything you added since.', yes: 'Put them back', no: 'Keep the box' })) return;
    if (voiceEdit !== mine || mine.drafted !== d || d.all == null) return;
    mine.data.samples = d.all; d.all = d.short = null; keepPlace(render);
  }
  function draftNote() {
    const { drafted: d, other, data } = voiceEdit, n = d?.filled.length, bad = voiceEdit.trouble && trouble(voiceEdit.trouble);
    return [bad,
      other && h('div', { className: 'notice wrong', role: 'alert' }, h('p', {}, h('b', {}, 'Check the customer. Nothing was filled in. '), `These samples seem to be from ${[other.name && `"${other.name}"`, other.site].filter(Boolean).join(', ')}, but this voice is for ${[data.name.trim() && `"${data.name.trim()}"`, data.site.trim()].filter(Boolean).join(', ')}.`),
        btn('Fill in anyway', () => { applyDraft(voiceEdit, other, data.samples.trim()); keepPlace(render); }), btn("Don't", () => { voiceEdit.other = null; keepPlace(render); })),
      d && h('div', { className: 'notice', role: 'status' }, h('p', {}, h('b', {}, n ? `Claude filled in ${n} ${n === 1 ? 'box' : 'boxes'}. Nothing is saved yet. ` : d.all != null ? '' : 'Claude filled in nothing. '), n > 0 && `Check these, then save: ${d.filled.join(', ')}. `, d.note), n > 0 ? btn('Undo', undoDraft) : '',
        d.maybe && h('p', { className: 'warn' }, `Check the customer: the samples call them "${d.maybe}".`),
        d.all != null ? h('p', { className: 'samplenote' }, 'Only the best pieces of your samples are in the box now. ', btn('Put all my samples back', allSamples))
          : d.best && h('p', { className: 'samplenote' }, `Your samples are long (${data.samples.length.toLocaleString()} characters), and they go into every prompt that uses this voice. `, btn(d.best.n === 1 ? 'Keep only the best piece' : `Keep only the ${d.best.n} best pieces`, shortenSamples)))];
  }
  async function saveVoice() {
    const { data } = voiceEdit;
    data.name = data.name.trim();
    data.site = data.site.trim();
    const twin = voices.find((v) => v.id !== voiceEdit.id && v.name.toLowerCase() === data.name.toLowerCase());
    voiceEdit.error = !data.name ? 'Add the customer name before saving.' : twin ? `You already have a voice called "${twin.name}". Use a different name so you can tell them apart.` : '';
    if (voiceEdit.error) return render();
    if (voiceEdit.saving) return;
    // Saves only the boxes changed here, so a change made to this voice in another tab isn't lost.
    const base = JSON.parse(voiceEdit.before), other = voiceOf(voiceEdit.id);
    const mine = Object.keys(data).filter((k) => data[k] !== base[k]);
    const clash = other ? mine.filter((k) => (other[k] ?? '') !== (base[k] ?? '') && other[k] !== data[k]) : [];
    voiceEdit.saving = true;
    if (clash.length) {
      const names = clash.map((k) => Object.fromEntries(PLData.VOICE_FIELDS)[k] ?? 'Shortcut').join(', ');
      if (!await ask({ title: 'Replace the newer change?', more: `This voice was also changed in another tab: ${names}. Saving puts yours in its place.`, yes: 'Save mine', no: 'Keep editing' })) { if (voiceEdit) voiceEdit.saving = false; return; }
    }
    const saved = { ...(other ?? data), ...Object.fromEntries(mine.map((k) => [k, data[k]])), id: voiceEdit.id ?? uid() }, isNew = !voiceOf(saved.id), made = !voiceEdit.id;
    const was = [voices, voiceId];
    voices = isNew ? [...voices, saved] : voices.map((v) => (v.id === saved.id ? saved : v));
    if (made) voiceId = saved.id;
    if (!await write({ voices, voiceId })) { [voices, voiceId] = was; if (voiceEdit) voiceEdit.saving = false; return; }
    if (view !== 'voice') return;
    if (voiceEdit.back === 'fill' && fill) {
      if (fill.voice?.id === saved.id) {
        // A name or website typed by hand belonged to the old details.
        if (stampOf(fill.voice) !== stampOf(saved)) { dropDetails(fill.values); dropDetails(fill.draft); }
        fill.voice = saved;
        keepDraft(fill.prompt, saved, fill.values);
      } else if (made) switchFill(saved);
    }
    fromVoiceForm();
    toast(made ? `Saved. ${saved.name} is now the selected voice.` : `Saved the voice for ${saved.name}.`);
  }
  async function deleteVoice() {
    const { id } = voiceEdit, name = voiceOf(id)?.name ?? voiceEdit.data.name;
    if (!await ask({ title: `Delete the voice for "${name}"?`, more: "Its details and writing samples will be gone for good. Your prompts stay. You can't undo this.", yes: 'Delete voice' })) return;
    const was = [voices, voiceId];
    voices = voices.filter((v) => v.id !== id);
    if (voiceId === id) voiceId = null;
    if (!await write({ voices, voiceId })) { [voices, voiceId] = was; return; }
    for (const k of [...typed.keys()]) if (k.endsWith(`|${id}`) && k !== slot(fill?.prompt.id, fill?.voice)) typed.delete(k);
    if (fill?.voice?.id === id) switchFill(null);
    if (view === 'voice') fromVoiceForm();
  }

  function drawBrowse() {
    const folder = currentFolder();
    folderId = folder?.id ?? null;
    if (!folder?.prompts.some((p) => p.id === promptId)) promptId = folder?.prompts[0]?.id ?? null;

    const rail = h('nav', { className: 'rail', 'aria-label': 'Folders' },
      lib.folders.map((f, i) => {
        const b = btn('', () => { folderId = f.id; promptId = null; render(); }, f === folder ? 'on' : '', { draggable: true, title: f.name });
        b.append(FOLDER_KEYS[i] ? cap(FOLDER_KEYS[i]) : h('span', { style: 'width:24px' }), h('span', { className: 'name' }, f.name), h('span', { className: 'count' }, String(f.prompts.length)));
        dragSource(b, 'folder', f.id);
        dropTarget(b, 'drop', (kind, id) => (kind === 'prompt' ? movePrompt(id, f.id, null) : moveFolder(id, f.id)));
        return b;
      }),
      btn('+ New folder', addFolder, 'plain'));

    const rows = folder?.prompts.map((p, i) => {
      const all = PLVars.list(p.body), count = all.filter((v) => !PLData.fromVoice(v)).length;
      const facts = [count && `${count} ${count === 1 ? 'variable' : 'variables'}`, all.length > count && 'uses voice'].filter(Boolean).join(', ');
      const b = btn('', () => use(p), 'use');
      b.append(PROMPT_KEYS[i] ? cap(PROMPT_KEYS[i].toUpperCase()) : h('span', { style: 'width:24px' }), h('span', { className: 'title' }, p.title),
        facts ? h('small', {}, facts) : '', p.key ? cap(comboLabel(p.key)) : '');
      const row = h('div', { className: `row${p.id === promptId ? ' sel' : ''}`, draggable: true }, b, btn('Edit', () => startEdit(p, folder.id), 'plain', { 'aria-label': `Edit ${p.title}` }));
      row.dataset.id = p.id;
      dragSource(row, 'prompt', p.id);
      dropTarget(row, 'above', (kind, id) => kind === 'prompt' && movePrompt(id, folder.id, p.id));
      return row;
    }) ?? [];

    const pane = h('section', { className: 'pane' },
      h('div', { className: 'bar' }, h('h2', {}, folder?.name ?? 'No folders yet'),
        folder && btn('Rename folder', () => renameFolder(folder), 'plain'),
        folder && btn('Delete folder', () => deleteFolder(folder), 'plain'),
        h('div', { className: 'makes' }, folder && btn('+ New prompt', () => startEdit(null, folder.id), 'main'), btn(aiLabel(), () => openAi('create'), heldWork() ? 'held' : ''), btn(talks.library?.run ? 'Claude is looking at your library' : libraryHeld() ? 'Go back to your library chat' : 'Chat with your library', () => showChat('library'), libraryHeld() ? 'held' : ''),
          talks.prompt && btn(talks.prompt.run ? 'Claude is working on your prompt' : `Go back to your ${chatDirty(talks.prompt) ? 'unsaved ' : ''}chat about "${nowOf(talks.prompt).title.trim().slice(0, 40) || 'a prompt'}"`, () => showChat('prompt'), 'held'))),
      h('div', { className: 'list' }, rows.length ? rows : h('div', { className: 'empty' }, folder ? 'This folder is empty. Add a prompt, or drag one onto the folder name.' : 'Make a folder to hold your prompts.')));

    const picker = h('input', { type: 'file', accept: '.json,application/json', hidden: true, on: { change: (e) => { const f = e.target.files[0]; e.target.value = ''; restore(f); } } });
    const opens = `Opens with ${comboLabel(lib.openKey)}`;
    const openKey = listenBtn('open', opens, opens, 'plain', (combo) => { commit((l) => { l.openKey = combo; }); render(); }, { title: 'Change the shortcut that opens the library' });
    return [topBar(), h('div', { className: 'browse main-area' }, rail, pane),
      h('div', { className: 'foot' }, hint('Esc', 'Close', close), hint(isMac ? 'Cmd+V' : 'Ctrl+V', 'Add copied prompt', addFromClipboard),
        h('span', {}, cap('1'), '-', cap('9'), 'folder'), h('span', {}, cap('A'), '-', cap('Z'), 'prompt'), 
        h('span', { className: 'push' }, openKey, btn('Back up', backup, 'plain'), btn('Restore', () => picker.click(), 'plain'), picker))];
  }

  const picking = () => view === 'fill' && !fill.voice && PLData.needsVoice(fill.prompt.body);
  const valueOf = (v) => fill.values[v.key] ?? PLData.valueFrom(v, fill.voice) ?? v.start;
  function drawFill() {
    const { prompt, voice, values } = fill;
    const vars = PLVars.list(prompt.body);
    const preview = h('div', { className: 'preview', 'aria-label': 'Preview', tabIndex: -1 });
    const side = h('section', { className: 'side' }, h('h3', {}, 'What goes into the chat'), preview);
    const paint = (now) => {
      const filled = Object.fromEntries(vars.map((v) => [v.key, valueOf(v)]));
      preview.replaceChildren(...PLVars.pieces(prompt.body).map((p) => p.text ?? h('mark', { className: `${filled[p.key] ? '' : 'blank'}${p.key === now ? ' now' : ''}` }, filled[p.key] || p.name)));
      const mark = preview.querySelector('.now');
      if (mark) preview.scrollTop = mark.offsetTop - preview.offsetTop - preview.clientHeight / 3;
    };
    if (picking()) {
      paint();
      return [topBar(), h('div', { className: 'fill main-area' }, h('div', { className: 'form' }, h('h2', {}, prompt.title),
        voices.length ? [h('p', { className: 'pick' }, 'Which customer is this for?'), h('div', {}, voiceRows(null), h('div', { className: 'extra' }, btn('+ New voice', () => startVoice(null), 'vpick')))]
          : [h('p', { className: 'pick' }, "This prompt needs a customer's details, and you don't have any voices yet. Make one for your first customer to continue."), h('div', {}, btn('+ New voice', () => startVoice(null), 'vpick main', { style: 'flex:none' }))]), side),
      h('div', { className: 'foot' }, hint('Esc', 'Back to library', toLibrary), voices.length ? h('span', {}, cap('A'), '-', cap('Z'), 'pick a voice') : '')];
    }
    // {{Voice}} has no box of its own: it is edited in the voice, and shown in full in the preview.
    const fields = vars.filter((v) => v.key !== 'voice' || v.options || !voice).map((v) => {
      if (v.options && !v.options.includes(values[v.key])) delete values[v.key];
      const on = { input: (e) => { values[v.key] = e.target.value; fill.now.add(v.key); paint(v.key); }, focus: () => paint(v.key) };
      const field = v.options
        ? h('select', { className: 'field', on }, v.options.map((o) => h('option', { value: o, selected: o === valueOf(v) }, o)))
        : h('textarea', { className: 'field', rows: 1, value: valueOf(v), spellcheck: true, on });
      if (PLData.valueFrom(v, voice)) field.dataset.filled = 'yes';      // already filled in, so the cursor starts after it
      return h('label', {}, v.name, field.dataset.filled && h('small', {}, ' from the voice'), field);
    });
    paint();
    const note = voice && !PLData.usesVoice(prompt.body) ? "Not used in this prompt" : '';
    return [topBar(note, !note), h('div', { className: 'fill main-area' }, h('div', { className: 'form' }, h('h2', {}, prompt.title), fields.length ? fields : h('p', { className: 'pick' }, 'Filled in from the voice. Nothing to type.')), side),
      h('div', { className: 'foot' }, hint('Esc', 'Back to library', toLibrary), fields.length ? [hint('Enter', 'Next', () => nextField()), hint('Shift+Enter', 'New line', newLine)] : '',
        h('span', { className: 'push' }, btn('Insert into chat', finishFill, 'main')))];
  }
  const toLibrary = () => {
    if (ai?.paused && !ai.run) { forgetSource(); ai.wish = ''; }      // what was typed about a prompt goes when that prompt is left
    dropChat(edit);
    view = 'browse'; edit = null; past = null; render();
  };
  const fieldsNow = () => [...root.querySelectorAll('.field')];
  function focusField(i) {
    const f = fieldsNow()[i];
    f?.focus();
    f?.select?.();
    f?.scrollIntoView({ block: 'nearest' });
  }
  function nextField() {
    const i = fieldsNow().indexOf(root.activeElement);
    if (i >= 0 && i === fieldsNow().length - 1) finishFill(); else focusField(i + 1);
  }
  function newLine() {
    const f = root.activeElement;
    if (f?.tagName !== 'TEXTAREA') return;
    f.setRangeText('\n', f.selectionStart, f.selectionEnd, 'end');
    f.dispatchEvent(new Event('input'));
  }
  async function finishFill() {
    if (view !== 'fill' || picking()) return;
    const { prompt, voice } = fill;
    const text = PLVars.fill(prompt.body, Object.fromEntries(PLVars.list(prompt.body).map((v) => [v.key, valueOf(v)])));
    close();
    if (await send(text)) typed.delete(slot(prompt.id, voice));
  }

  // A prompt opened for editing. `before` is how it looked then, to tell whether anything changed.
  function snapshot(prompt, inFolder) {
    const e = { id: prompt?.id ?? null, title: prompt?.title ?? '', body: prompt?.body ?? '', key: prompt?.key ?? null, folder: inFolder, error: '', past: 0 };
    e.before = JSON.stringify([e.title, e.body, e.key, e.folder]);
    return e;
  }
  function startEdit(prompt, inFolder) {
    edit = snapshot(prompt, inFolder);
    view = 'edit';
    render();
    countPast();
  }
  function countPast() {
    const mine = edit;
    if (mine.id) pastOf(mine.id).then((list) => { mine.past = list.length; if (edit === mine && view === 'edit') showPastButton(); }, () => {});
  }
  // A copied prompt that starts with a "Title:" line and then a "Folder:" line fills those boxes in.
  function readCopied(text) {
    text = text.replace(/\r\n?/g, '\n').replace(/^\ufeff/, '').trim();
    const m = text.match(/^title:[ \t]*(.+)\nfolder:[ \t]*(.+)(?:\n|$)/i);
    return m ? { title: m[1].trim(), folder: m[2].trim(), body: text.slice(m[0].length).trim() } : { title: '', folder: '', body: text };
  }
  async function addFromClipboard() {
    let text;
    try { text = await navigator.clipboard.readText(); }
    catch { return toast(`Chrome didn't allow reading the clipboard. Press ${isMac ? 'Cmd+V' : 'Ctrl+V'} instead.`); }
    if (view === 'browse') addCopied(text);
  }
  function addCopied(text) {
    const got = readCopied(text);
    if (!got.body) return toast('Nothing to add. Copy the prompt text first.');
    const match = lib.folders.find((f) => f.name.toLowerCase() === got.folder.toLowerCase());
    startEdit(null, match?.id ?? (got.folder ? NEW_FOLDER : folderId));
    Object.assign(edit, { title: got.title, body: got.body, newFolder: !match && got.folder ? got.folder : lib.folders.length ? null : 'My prompts' });
    if (edit.newFolder) edit.folder = NEW_FOLDER;
    render();
  }

  const dirtyOf = (e) => !!e && e.before !== JSON.stringify([e.title, e.body, e.key, e.folder]);
  const isDirty = () => dirtyOf(edit);

  function drawEdit() {
    const info = h('span', { className: 'push' });
    const refresh = () => {
      const all = PLVars.list(edit.body), list = (v) => v.map((x) => x.name).join(', ');
      const own = all.filter((v) => !PLData.fromVoice(v)), auto = all.filter(PLData.fromVoice);
      const warn = root.querySelector('.warn');
      if (warn && edit.ai) showLost(warn);
      info.textContent = `${edit.body.length.toLocaleString()} characters${own.length ? `. Asks for: ${list(own)}` : ''}${auto.length ? `. From the voice: ${list(auto)}` : ''}`;
    };
    const body = h('textarea', { id: 'pl-body', value: edit.body, 'aria-label': 'Prompt', placeholder: 'Paste or write your prompt. Put anything that changes in double braces, like {{Topic}}. {{Voice}}, {{Customer name}} and {{Website}} fill in from the selected voice.', on: { input: () => { edit.body = body.value; refresh(); } } });
    const put = (text, selFrom, selTo) => {
      const at = body.selectionStart;
      body.focus();
      body.setRangeText(text, at, body.selectionEnd, 'end');
      body.setSelectionRange(at + selFrom, at + selTo);
      edit.body = body.value; refresh();
    };
    const addVar = () => {
      const picked = body.value.slice(body.selectionStart, body.selectionEnd).replace(/[{}\n]/g, ' ').trim() || 'Name';
      put(`{{${picked}}}`, 2, 2 + picked.length);
    };
    const addList = () => put('{{Name: first | second | third}}', 2, 6);
    refresh();
    return [h('div', { className: 'edit main-area' },
      h('div', { className: 'three' },
        h('label', {}, 'Title', h('input', { id: 'pl-title', value: edit.title, on: { input: (e) => { edit.title = e.target.value; } } })),
        h('label', {}, 'Folder', h('select', { on: { change: (e) => { edit.folder = e.target.value; } } }, lib.folders.map((f) => h('option', { value: f.id, selected: f.id === edit.folder }, f.name)),
          edit.newFolder && h('option', { value: NEW_FOLDER, selected: edit.folder === NEW_FOLDER }, `${edit.newFolder} (new)`))),
        shortcutBox('prompt', edit)),
      h('div', { className: 'tools' }, btn('Make variable', addVar, '', { title: 'Turns the selected words into a variable' }), btn('Add a pick list', addList), btn('Add voice', () => put('{{Voice}}', 9, 9), '', { title: "Adds {{Voice}}, which fills in the selected customer's voice" }), !edit.ai && btn('Improve with Claude', improveThis), btn('Chat with Claude', chatAbout), info),
      edit.ai && aiNote(), body, edit.error && h('p', { className: 'err', role: 'alert' }, edit.error)),
    h('div', { className: 'foot' }, hint('Esc', 'Back to library', () => leave()),
      h('span', { className: 'push' }, btn(pastLabel(), () => { const { id } = edit; leave(() => showPast(id)); }, 'plain pastbtn', { hidden: !edit.past }), edit.id && btn('Delete prompt', () => deletePrompt(edit.id), 'plain bad'), btn(`Save (${isMac ? 'Cmd' : 'Ctrl'}+S)`, saveEdit, 'main')))];
  }
  // The prompt may have been changed or deleted in another tab since it was opened here.
  // Boxes not touched here take the newer value. Text changed in both places is asked about.
  async function meetNewer(mine) {
    const now = promptOf(mine.id), [title, body, key, folder] = JSON.parse(mine.before);
    if (!now) {
      const to = lib.folders.find((f) => f.id === mine.folder) ?? lib.folders[0];
      if (!await ask({ title: 'This prompt was deleted', more: `It was deleted while you had it open. Save it again${to && mine.folder !== NEW_FOLDER ? ` in the "${to.name}" folder` : ''}?`, yes: 'Save it again', no: 'Keep editing' })) return false;
      if (to && mine.folder !== NEW_FOLDER) mine.folder = to.id;
      return true;
    }
    if (now.body !== body && now.body !== mine.body && mine.body !== body && !await ask({ title: 'Replace the newer text?', more: 'This prompt was changed after you opened it here. Saving puts your text in its place. The newer text will be kept in Earlier versions.', yes: 'Save mine', no: 'Keep editing' })) return false;
    if (mine.body === body) mine.body = now.body;
    if (mine.title === title) mine.title = now.title;
    if (mine.key === key) mine.key = now.key;
    if (mine.folder === folder) mine.folder = folderOf(mine.id)?.id ?? folder;
    return true;
  }
  async function saveEdit() {
    if (edit.saving) return;
    edit.title = edit.title.trim();
    edit.error = !edit.body.trim() ? 'Write the prompt before saving.' : '';
    if (edit.error) return render();
    const mine = edit;
    if (!await unsentIsFine(mine, 'Save') || edit !== mine || mine.saving) return;
    mine.saving = true;
    if (mine.id && !await meetNewer(mine)) { mine.saving = false; return; }
    if (edit !== mine) return;
    if (mine.folder !== NEW_FOLDER && lib.folders.length && !lib.folders.some((f) => f.id === mine.folder)) {      // never guess whose folder it should be
      Object.assign(mine, { saving: false, folder: lib.folders[0].id, error: `The folder you chose was deleted. It's set to "${lib.folders[0].name}" now. Pick the right one, then save.` });
      return render();
    }
    const clash = mine.key && mine.key !== promptOf(mine.id)?.key && comboProblem(mine.key, mine.id);
    if (clash) { mine.saving = false; mine.error = `${clash} Pick another shortcut.`; return render(); }
    const saved = { id: mine.id ?? uid(), title: mine.title || mine.body.trim().split('\n')[0].slice(0, 60), body: mine.body, key: mine.key };
    const now = promptOf(mine.id), more = {};
    let to = mine.folder === NEW_FOLDER ? uid() : mine.folder;
    try { if (now && (now.title !== saved.title || now.body !== saved.body)) more[pastKey(now.id)] = PLData.addVersion(await pastOf(now.id), now, saved, Date.now()); }
    catch { mine.saving = false; return toast(NOT_SAVED); }
    const ok = await commit((l) => {
      if (mine.folder === NEW_FOLDER) l.folders.push({ id: to, name: mine.newFolder, prompts: [] });
      const dest = l.folders.find((f) => f.id === to) ?? l.folders[0] ?? l.folders[l.folders.push({ id: uid(), name: 'My prompts', prompts: [] }) - 1];
      to = dest.id;
      const from = l.folders.find((f) => f.prompts.some((p) => p.id === saved.id));
      if (from === dest) dest.prompts[dest.prompts.findIndex((p) => p.id === saved.id)] = saved;
      else { if (from) from.prompts = from.prompts.filter((p) => p.id !== saved.id); dest.prompts.push(saved); }
    }, more);
    mine.saving = false;
    if (!ok) return;
    for (const k of [...typed.keys()]) if (k.startsWith(`${saved.id}|`)) typed.delete(k);
    dropChat(mine);
    if (mine.ai && ai && !ai.run) {      // clear only what this prompt was made from
      if (mine.ai.mode === 'create') ai.need = ''; else { if (!mine.ai.picked) ai.pasted = ''; ai.wish = ''; }
      forgetSource();
    }
    if (edit !== mine) return;
    folderId = to; promptId = saved.id;
    toLibrary();
  }
  // Leaves a screen, asking first when something typed there isn't saved.
  async function leave(then = toLibrary) {
    const what = view === 'edit' && isDirty() ? 'prompt' : view === 'voice' && voiceDirty() ? 'voice' : null;
    if (!what && view === 'edit' && !await unsentIsFine(edit, 'Leave')) return;
    if (what && !await ask({ title: 'Leave without saving?', more: `Your changes to this ${what} will be lost.`, yes: 'Discard changes', no: 'Keep editing' })) return;
    if (view === 'edit' && edit?.ai && ai && !ai.run) forgetSource();
    then();
  }

  // ---------- Create and Improve with Claude ----------
  // The page never sees the API key. It opens a connection to the background script, which does the asking.
  const AI_MAX = 60000;
  const blankAi = () => ({ mode: 'create', kind: 'auto', need: '', pasted: '', wish: '', from: null, fromEditor: false, phase: 'form', asked: false, questions: [], answers: [], paused: null, run: null, text: '', since: 0, error: null, result: null });
  const sourceOf = () => (ai.from ? ai.from.body : ai.pasted);
  const aiWaiting = () => !!ai && !!(ai.run || ai.result || ai.need || ai.pasted || ai.wish || ai.answers.some(Boolean) || dirtyOf(ai.from));
  // Work that starting something else would throw away.
  const heldWork = () => !!ai && !!(ai.run || ai.result || ai.phase === 'ask' || (ai.fromEditor && (dirtyOf(ai.from) || ai.wish || ai.questions.length || ai.error)));
  const aiLabel = () => (ai?.run ? 'Claude is working' : ai?.result ? 'Your prompt from Claude is ready' : ai?.phase === 'ask' ? 'Claude has a question' : heldWork() ? 'Go back to your unfinished prompt' : 'Create or improve with Claude');
  // Questions Claude asked belong to the text they were about.
  const newSource = () => { ai.asked = false; ai.questions = []; ai.answers = []; ai.error = null; };
  function forgetSource() { if (!ai) return; ai.from = null; ai.paused = null; ai.fromEditor = false; ai.phase = 'form'; newSource(); }

  // Shows what is going on with Claude: a finished result, a question, work in progress, or the empty form.
  function showAi() {
    if (ai.result) useResult(); else { view = 'ai'; freshPick(); }
    if (dialog.open) render(); else open(view);
    if (view === 'ai') checkReady();
  }
  function openAi(mode) {
    ai ??= blankAi();
    if (!heldWork()) {
      if (ai.paused || ai.fromEditor) { forgetSource(); ai.wish = ''; }      // they were about a prompt that has been left
      ai.mode = mode;
    }
    showAi();
  }
  // A picked prompt may have been changed or deleted since. Improve what is saved now, never an old copy.
  function freshPick() {
    if (!ai?.from || ai.fromEditor || ai.run || ai.mode !== 'improve') return true;
    const now = promptOf(ai.from.id), was = ai.from, chatHere = () => { if (talks.prompt?.edit === was) talks.prompt.edit = ai.from; };
    if (now && now.body === ai.from.body) { ai.from = snapshot(now, folderOf(now.id).id); chatHere(); return true; }
    // Never send right after a surprise: say what happened first. Questions and answers stay.
    if (now) { ai.from = snapshot(now, folderOf(now.id).id); chatHere(); ai.error = { message: 'This prompt was changed since you picked it. The newer text is used now. Check it, then go on.' }; return false; }
    const old = ai.from.body, room = !ai.pasted;
    ai.from = null; ai.phase = 'form';
    if (room) ai.pasted = old; else newSource();
    ai.error = { message: room ? 'The prompt you picked was deleted. Its text is still here if you want to use it.' : 'The prompt you picked was deleted. Pick or paste another one.' };
    return false;
  }
  function improveThis() {
    if (!edit.body.trim()) { edit.error = 'Write or paste a prompt first.'; return render(); }
    if (ai?.paused && ai.paused.edit === edit) {      // back to the same prompt: what was typed about it is still here
      if (ai.paused.body !== edit.body) newSource();
      Object.assign(ai, { from: edit, fromEditor: true, mode: 'improve', paused: null, phase: 'form', error: null });
      return showAi();
    }
    if (heldWork()) return toast(ai.run ? 'Claude is still busy with another prompt.' : ai.result ? 'Claude finished another prompt. Look at that one first.' : 'You have another prompt unfinished with Claude.', { label: 'Show it', run: () => leave(showAi) });
    ai = { ...blankAi(), need: ai?.need ?? '', pasted: ai?.pasted ?? '', mode: 'improve', from: edit, fromEditor: true };
    showAi();
  }
  function checkReady() {
    Promise.resolve().then(() => chrome.runtime.sendMessage({ type: 'ai-ready' })).then((got) => {
      if (!got?.ok || (aiReady?.ready === got.ready && aiReady?.model === got.model)) { if (got?.ok) aiReady = got; return; }
      const quiet = !aiReady && got.ready;      // nothing on screen depends on it yet
      aiReady = got;
      for (const x of [ai, talks.prompt, talks.library]) if (got.ready && x?.error?.code === 'no-key') x.error = null;
      const working = view === 'ai' ? ai.run : view === 'chat' ? talks[chatting].run : true;
      if (!working && !quiet) keepPlace(render);
      else root.querySelector('.uses')?.replaceChildren(view === 'chat' ? chatUses() : usesText());
    }, () => {});
  }
  // Redraws without losing the cursor.
  function keepPlace(draw) {
    const was = root.activeElement, id = was?.id, at = was?.selectionStart, to = was?.selectionEnd;
    draw();
    const now = id && root.getElementById(id);
    if (now) { now.focus(); if (at != null) try { now.setSelectionRange(at, to); } catch { /* a menu has no cursor */ } }
  }
  // What went wrong, or that a key is needed, with the way to fix it.
  function trouble(error) {
    const needKey = aiReady && !aiReady.ready, fix = needKey || ['no-key', 'bad-key', 'no-credit', 'workspace', 'not-allowed', 'no-model', 'limit', 'blocked'].includes(error?.code);
    if (error) return h('div', { className: 'notice wrong', role: 'alert' }, h('p', {}, error.code && h('b', {}, "Claude couldn't do this. "), error.message, error.ref && h('small', {}, `Reference for Claude support: ${error.ref}`)), fix && btn('Open Settings', openSettings, needKey ? 'main' : ''));
    return needKey && h('div', { className: 'notice' }, h('p', {}, 'To use this, you need a Claude API key. Add one in Settings, then come back here.'), btn('Open Settings', openSettings, 'main'));
  }
  const usesText = () => (aiReady && !aiReady.ready ? '' : `Sends ${ai.phase === 'ask' ? 'your prompt, these answers' : ai.questions.length ? "what's on this screen, your answers to Claude's questions" : "what's on this screen"} and your folder names to Claude, using your API key${aiReady?.model ? ` and ${aiReady.model}` : ''}.`);

  function backFromAi() {
    if (ai.phase === 'ask') { ai.phase = 'form'; return render(); }
    if (ai.fromEditor) {
      edit = ai.from;
      Object.assign(ai, { from: null, fromEditor: false, paused: { edit, body: edit.body }, error: null });
      view = 'edit'; return render();
    }
    toLibrary();
  }

  const typedAny = () => !!(ai.mode === 'create' ? ai.need : ai.pasted || ai.wish);
  function drawAi() {
    const working = !!ai.run;
    const area = (id, label, key, more = {}) => h('label', { className: more.grow ? 'grow' : '' }, label, more.note && h('small', {}, ` ${more.note}`),
      h('textarea', { id, value: ai[key], placeholder: more.eg ?? '', rows: more.grow ? 4 : 1, 'data-first': more.first, on: { input: (e) => { ai[key] = e.target.value; const c = root.querySelector('.cleartext'); if (c) c.hidden = !typedAny(); if (key !== 'need') { ai.asked = false; ai.questions = []; ai.answers = []; } } } }));
    const title = ai.fromEditor ? `Improve ${ai.from.title.trim() ? `"${ai.from.title.trim()}"` : 'this prompt'}` : null;
    const mode = (id, label) => btn(label, () => { ai.mode = id; ai.phase = 'form'; ai.error = null; freshPick(); render(); }, ai.mode === id ? 'on' : '', { 'aria-pressed': String(ai.mode === id), disabled: working });
    const top = h('div', { className: 'top' }, title || working ? h('h2', {}, title ?? (ai.mode === 'create' ? 'Create a prompt' : 'Improve a prompt')) : h('div', { className: 'modes', role: 'group', 'aria-label': 'What to do' }, mode('create', 'Create a prompt'), mode('improve', 'Improve a prompt')), h('span', { className: 'brand' }, 'Prompts Handled'));
    const foot = (...kids) => h('div', { className: 'foot' }, ...kids);

    if (working) {
      const live = h('div', { className: 'live', role: 'region', 'aria-label': 'The prompt so far', tabIndex: 0, 'data-first': true }, ai.text);      // not a button, so a stray Enter can't stop the work
      return [top, h('div', { className: 'aiform main-area' }, h('div', { className: 'working' }, h('div', { className: 'state', role: 'status' }, h('span', { className: 'dot' }), h('span', { className: 'doing' }, doingText(ai))), h('p', { className: 'small' }, 'You can close this window. A message on this page will tell you when it\'s ready.'), live)),
        foot(hint('Esc', 'Stop', stopAi), h('span', {}, 'Stopping may still cost a little.'), h('span', { className: 'push' }, btn('Close and keep going', close)))];
    }

    const needKey = aiReady && !aiReady.ready;
    const notice = trouble(ai.error);
    const uses = h('p', { className: 'small uses' }, usesText());

    if (ai.phase === 'ask') {
      return [top, h('div', { className: 'aiform main-area', style: 'overflow:auto' }, notice, h('h2', {}, ai.questions.length === 1 ? 'Claude has a question first' : `Claude has ${ai.questions.length} questions first`), h('p', { className: 'small' }, 'Answer what you can. Leave the rest empty and Claude will choose.'),
        ai.questions.map((q, i) => h('label', {}, q, h('textarea', { id: `pl-answer-${i}`, className: 'field', rows: 2, value: ai.answers[i] ?? '', 'data-first': i === 0, on: { input: (e) => { ai.answers[i] = e.target.value; } } }))), uses),
      foot(hint('Esc', 'Back', backFromAi), hint('Enter', 'Next', nextAnswer), h('span', { className: 'push' }, btn(`Improve it (${isMac ? 'Cmd' : 'Ctrl'}+Enter)`, runAi, 'main')))];
    }

    const kinds = h('select', { id: 'pl-kind', on: { change: (e) => { ai.kind = e.target.value; about.textContent = PLData.KINDS.find(([id]) => id === ai.kind)[2]; } } }, PLData.KINDS.map(([id, label]) => h('option', { value: id, selected: id === ai.kind }, label)));
    const about = h('p', {}, PLData.KINDS.find(([id]) => id === ai.kind)[2]);
    const kindRow = h('div', { className: 'kindrow' }, h('label', {}, 'Kind of prompt', kinds), about);
    const wish = area('pl-wish', 'What should be better?', 'wish', { note: 'You can leave this empty.', eg: 'For example: shorter, and it should ask for the city', first: !!ai.from });
    const picker = allPrompts().length > 0 && h('select', { 'aria-label': 'Pick a saved prompt', id: 'pl-pick', on: { change: (e) => { root.querySelector('.usepick').disabled = !e.target.value; } } },
      h('option', { value: '' }, 'Or pick a saved prompt'), lib.folders.filter((f) => f.prompts.length).map((f) => h('optgroup', { label: f.name }, f.prompts.map((p) => h('option', { value: p.id }, p.title)))));
    const main = ai.mode === 'create'
      ? [area('pl-need', 'What do you need the prompt to do?', 'need', { grow: true, first: true, eg: 'For example: write a follow-up email after a sales call. I\'ll paste my notes from the call, and it should end with one clear next step.' }), kindRow]
      : [ai.from ? h('div', { className: 'grow' }, h('div', { className: 'pickrow' }, h('span', { className: 'lbl' }, ai.fromEditor ? 'Your prompt' : `Improving "${ai.from.title}"`), !ai.fromEditor && btn('Use a different prompt', () => { ai.from = null; newSource(); render(); })), h('textarea', { value: ai.from.body, readOnly: true, 'aria-label': 'The prompt to improve' }))
        : h('div', { className: 'grow' }, area('pl-pasted', 'Paste the prompt to improve', 'pasted', { grow: true, first: true }), picker && h('div', { className: 'pickrow', style: 'margin-top:8px' }, picker, btn('Use this one', () => { const p = promptOf(picker.value); if (p) { ai.from = snapshot(p, folderOf(p.id).id); newSource(); render(); } }, 'usepick', { disabled: true }))), wish, kindRow];
    const asked = ai.mode === 'improve' && ai.questions.length > 0 && h('div', { className: 'notice' }, h('p', {}, `Claude asked ${plural(ai.questions.length, 'question')}. Your answers are kept, and are sent too.`), btn('Show the questions', () => { ai.phase = 'ask'; render(); }));
    return [top, h('div', { className: 'aiform main-area', style: 'overflow:auto' }, notice, asked, main, uses),
      foot(hint('Esc', ai.fromEditor ? 'Back to prompt' : 'Back to library', backFromAi), !ai.from && btn('Clear text', () => { if (ai.mode === 'create') ai.need = ''; else { ai.pasted = ''; ai.wish = ''; } newSource(); render(); }, 'plain cleartext', { hidden: !typedAny() }),
        h('span', { className: 'push' }, btn(`${ai.mode === 'create' ? 'Write the prompt' : 'Improve it'} (${isMac ? 'Cmd' : 'Ctrl'}+Enter)`, runAi, needKey ? 'faded' : 'main')))];
  }
  function nextAnswer() {
    const all = fieldsNow(), i = all.indexOf(root.activeElement);
    if (i === all.length - 1) root.querySelector('.foot .main')?.focus(); else focusField(i + 1);
  }
  const doingText = (x) => { const n = Math.floor((Date.now() - x.since) / 1000); return `${x.text ? 'Claude is writing' : 'Claude is thinking'}${n > 2 ? `, ${n} seconds so far` : ''}`; };
  const showDoing = (x) => { const d = root.querySelector('.doing'); if (d) d.textContent = doingText(x); };
  const tooLong = (text) => `That's ${text.length.toLocaleString()} characters. Claude can take up to ${AI_MAX.toLocaleString()} here.`;

  // Nothing goes to Claude until the person has seen what gets sent and said yes, once. The background script checks this too.
  function agreedFirst(again) {
    if (!aiReady?.ready || aiReady.agreed) return true;
    if (aiReady.agreed === undefined) { toast('To finish the update, open chrome://extensions and click the round arrow on Prompts Handled. Copy what you typed here first, then refresh this page.'); return false; }      // the old background script is still running
    ask({ title: 'Before you use Claude', look: 'main', yes: 'I agree, send it', no: 'Not now', more: "When you ask Claude for something, this is sent to Anthropic, the company that makes Claude, using your API key:\n\n\u2022 What you type or paste, including writing samples\n\u2022 The prompt you're working on, and your folder names\n\u2022 In the library chat, the title, length, variable names and first 400 characters of each prompt\n\nClaude uses it to answer you. Nobody else gets it. Any private details in it, such as a customer's, are sent too.\n\nYou're asked only once. Removing your key in Settings takes back your OK." }).then(async (ok) => {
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
    try { port = chrome.runtime.connect({ name: 'ai' }); } catch { on.failed({ message: 'The extension was updated. Copy anything you typed, then refresh this page and try again.' }); return null; }
    run.stop = () => { if (!open) return false; open = false; clearInterval(run.clock); try { port.disconnect(); } catch { /* already closed */ } return true; };
    run.clock = setInterval(() => on.tick?.(), 1000);
    const failed = (error) => { if (error.code === 'ask-first' && aiReady) aiReady.agreed = false; if (run.stop()) on.failed(error); };
    port.onMessage.addListener((m) => {
      if (!open) return;
      if (m.type === 'progress') on.text?.(m.text);
      if (m.type === 'failed') failed(m);
      if (m.type === 'done' && run.stop()) on.done(m.answer);
    });
    port.onDisconnect.addListener(() => {
      const old = /Receiving end does not exist/.test(chrome.runtime.lastError?.message);
      failed({ message: old ? 'To finish the update, open chrome://extensions and click the round arrow on Prompts Handled. Copy what you typed here first, then refresh this page.' : 'That was interrupted. Nothing you typed was lost. Try again.' });
    });
    port.postMessage(job);
    return run;
  }

  function runAi() {
    if (ai.run) return;
    if (!freshPick()) return render();
    const text = (ai.mode === 'create' ? ai.need : sourceOf()).trim();
    const say = (message) => { ai.error = { message }; keepPlace(render); };
    if (!text) return say(ai.mode === 'create' ? 'Describe what you need first. A sentence or two is enough.' : 'Paste a prompt first, or pick a saved one.');
    if (text.length > AI_MAX) return say(tooLong(text));
    const mine = ai;
    if (!agreedFirst(() => { if (view === 'ai' && ai === mine) runAi(); })) return;
    const seen = () => view === 'ai' && ai === mine;
    Object.assign(mine, { error: null, text: '', since: Date.now() });
    mine.run = askClaude({ mode: mine.mode, kind: mine.kind, text, wish: mine.mode === 'improve' ? mine.wish : '', folders: lib.folders.map((f) => f.name), mayAsk: mine.mode === 'improve' && !mine.asked, answers: mine.questions.map((question, i) => ({ question, answer: mine.answers[i] ?? '' })) }, {
      tick() { if (seen()) showDoing(mine); },
      text(t) {
        mine.text = t;
        const live = seen() && root.querySelector('.live');
        if (live) { const low = live.scrollHeight - live.scrollTop - live.clientHeight < 40; live.textContent = t; if (low) live.scrollTop = live.scrollHeight; showDoing(mine); }
      },
      failed(error) { mine.run = null; mine.error = error; if (seen()) render(); else tellAi("Claude couldn't finish your prompt."); },
      done(answer) {
        mine.run = null;
        if (answer.questions) Object.assign(mine, { questions: answer.questions, answers: [], asked: true, phase: 'ask' });
        else mine.result = answer;
        if (seen()) showAi(); else tellAi(mine.result ? 'Your prompt is ready.' : 'Claude has a question about your prompt.');
      },
    });
    render();
  }
  function stopAi() {
    if (!ai?.run?.stop()) return;
    ai.run = null;
    render();
    toast('Stopped. Nothing you typed was lost.');
  }
  const tellAi = (message) => { refresh(); return toast(message, { label: 'Show it', run: () => { if (ai) leave(showAi); } }); };

  // Puts Claude's prompt in the ordinary editor. Nothing is saved until the person saves it there.
  function useResult() {
    const got = ai.result, from = ai.mode === 'improve' ? ai.from : null;
    ai.result = null; ai.phase = 'form';
    if (from) edit = { ...from, title: from.title.trim() ? from.title : got.title, body: got.prompt, error: '', saving: false };
    else {
      const match = lib.folders.find((f) => f.name.toLowerCase() === got.folder.toLowerCase());
      edit = { ...snapshot(null, match?.id ?? (got.folder || !lib.folders.length ? NEW_FOLDER : currentFolder().id)), title: got.title, body: got.prompt };
      if (edit.folder === NEW_FOLDER) edit.newFolder = got.folder || 'My prompts';
    }
    const old = ai.mode === 'improve' ? sourceOf() : null;
    const t = talks.prompt;
    if (from && t?.edit === from) { t.edit = edit; t.undone = []; t.steps.push({ body: edit.body, title: edit.title }); t.talk.push({ from: 'note', text: 'Claude improved the prompt.' }); }
    edit.ai = { note: got.note, kind: got.kind, old, other: old, mine: false, picked: !!from, mode: ai.mode };
    edit.ai.start = aiState();
    view = 'edit';
    countPast();
  }
  // Everything on the result screen that Try again would drop.
  const aiState = () => { const { mine, other } = edit.ai, both = [edit.body, other]; return JSON.stringify([edit.title, edit.key, edit.folder, ...(mine ? both.reverse() : both)]); };
  function showLost(el) {
    const lost = edit.ai.old == null || edit.ai.mine ? [] : PLData.lostCodes(edit.ai.old, edit.body), it = lost.length === 1 ? 'it' : 'them';
    el.hidden = !lost.length;
    el.textContent = `Missing or changed in Claude's version: ${lost.join(', ')}. Put ${it} back if you still need ${it}.`;
  }
  function aiNote() {
    const warn = h('p', { className: 'warn' });
    showLost(warn);
    const { note, kind, other, mine } = edit.ai, name = PLData.KINDS.find(([id]) => id === kind)?.[1];
    return h('div', { className: 'notice' }, h('p', {}, h('b', {}, mine ? 'This is your original. ' : edit.id ? "Claude rewrote this. Your saved prompt hasn't changed yet. " : "Claude wrote this. It isn't saved yet. "), mine ? "Claude's version is still here if you want it." : `${note}${name && ai?.kind === 'auto' ? ` Kind: ${name}.` : ''}`),
      other != null && btn(mine ? "Show Claude's version" : 'Show my original', () => { [edit.body, edit.ai.other] = [edit.ai.other, edit.body]; edit.ai.mine = !mine; render(); }),
      ai && btn('Try again', tryAgain),
      warn);
  }
  async function tryAgain() {
    if (edit.saving || !ai) return;
    if (aiState() !== edit.ai.start && !await ask({ title: 'Ask Claude again?', more: 'The changes you made on this screen will be lost.', yes: 'Ask again', no: 'Keep editing' })) return;
    if (!ai || view !== 'edit') return;
    const was = edit;
    if (!(ai.mode === 'improve' && ai.from) && !await unsentIsFine(edit, 'Ask again')) return;
    if (!ai || edit !== was) return;
    if (ai.mode === 'improve' && ai.from && talks.prompt?.edit === edit) talks.prompt.edit = ai.from; else dropChat(edit);
    edit = null; ai.phase = 'form'; showAi();
  }

  // ---------- chat ----------
  const nowOf = (c) => c.steps.at(-1);
  const chatDirty = (c) => c.edit.before !== JSON.stringify([nowOf(c).title, nowOf(c).body, c.edit.key, c.edit.folder]);
  const changedChat = (c) => nowOf(c).body !== c.steps[0].body || nowOf(c).title !== c.steps[0].title;
  const libraryHeld = () => { const c = talks.library; return !!c && !!(c.run || c.offer || c.input.trim() || c.error); };
  const chatWaiting = () => libraryHeld() || (!!talks.prompt && !!(talks.prompt.run || talks.prompt.input.trim() || chatDirty(talks.prompt)));
  // True when nothing typed to Claude would be lost, or the person says that's fine.
  async function unsentIsFine(e, yes) {
    const c = talks.prompt;
    return !(e && c?.edit === e && c.input.trim()) || ask({ title: `${yes} without sending?`, more: "You typed a message to Claude about this prompt and haven't sent it. It will be lost.", yes, no: 'Stay here' });
  }
  function dropChat(e) { if (e && talks.prompt?.edit === e) { talks.prompt.run?.stop(); talks.prompt = null; } }
  const blankTalk = () => ({ talk: [], input: '', run: null, text: '', since: 0, error: null });

  function showChat(which) {
    if (which === 'library') talks.library ??= { ...blankTalk(), offer: null };
    if (!talks[which]) return;
    chatting = which; view = 'chat';
    if (dialog.open) render(); else open('chat');
    checkReady();
  }
  function chatAbout() {
    if (!edit.body.trim()) { edit.error = 'Write or paste a prompt first.'; return render(); }
    const c = talks.prompt;
    if (c && c.edit !== edit) return toast('You have another chat open about a prompt.', { label: 'Show it', run: () => leave(() => showChat('prompt')) });
    if (!c) talks.prompt = { ...blankTalk(), edit, steps: [{ body: edit.body, title: edit.title }], plain: false };
    else if (nowOf(c).body !== edit.body || nowOf(c).title !== edit.title) { c.steps.push({ body: edit.body, title: edit.title }); c.undone = []; c.talk.push({ from: 'note', text: 'You changed the prompt yourself.' }); }
    showChat('prompt');
  }
  function backFromChat() {
    if (chatting === 'library') return toLibrary();
    const c = talks.prompt;
    edit = c.edit;
    Object.assign(edit, { body: nowOf(c).body, title: nowOf(c).title, error: '' });
    view = 'edit'; render();
  }
  async function saveChat() {
    const c = talks.prompt;
    if (!c || c.run || !chatDirty(c)) return;
    if (c.input.trim() && !await ask({ title: 'Save without sending your message?', more: "You typed a message to Claude and haven't sent it. Saving ends this chat, so the message will be lost.", yes: 'Save', no: 'Go back' })) return;
    if (talks.prompt !== c || view !== 'chat') return;
    c.input = '';
    backFromChat();
    saveEdit();
  }
  function undoStep() {
    const c = talks.prompt;
    if (c.steps.length < 2 || c.run) return;
    (c.undone ??= []).push(c.steps.pop());
    c.talk.push({ from: 'note', text: 'You undid the last change.' });
    keepPlace(render);
  }
  function redoStep() {
    const c = talks.prompt;
    if (!c.undone?.length || c.run) return;
    c.steps.push(c.undone.pop());
    c.talk.push({ from: 'note', text: 'You put the change back.' });
    keepPlace(render);
  }

  // Claude hears about what the person did with its suggestions as part of the conversation.
  const sentTalk = (c) => c.talk.map((t) => (t.from === 'claude' ? { from: 'you', text: t.sent ?? t.text } : { from: t.from === 'note' ? 'app' : 'person', text: t.text }));
  function sayIt() {
    const c = talks[chatting], which = chatting, text = c.input.trim();
    if (!text || c.run) return;
    const wrong = (message) => { c.error = { message }; keepPlace(render); };
    if (text.length > 4000) return wrong('That message is too long. Keep it under 4,000 characters.');
    if (which === 'prompt' && nowOf(c).body.length > AI_MAX) return wrong(tooLong(nowOf(c).body));
    if (!agreedFirst(() => { if (view === 'chat' && talks[which] === c) sayIt(); })) return;
    const held = c.offer, skipped = held && { from: 'note', text: 'Those steps were skipped. Nothing changed.' };
    if (held) { c.offer = null; c.talk.push(skipped); }
    c.talk.push({ from: 'person', text });
    Object.assign(c, { input: '', error: null, text: '', since: Date.now() });
    const known = which === 'library' ? PLData.catalog(lib) : null, was = which === 'prompt' ? nowOf(c) : null;
    const job = known ? { mode: 'library', catalog: { folders: known.folders, prompts: known.prompts }, talk: sentTalk(c) } : { mode: 'chat', title: was.title, text: was.body, talk: sentTalk(c) };
    const seen = () => view === 'chat' && chatting === which && talks[which] === c;
    // A message that got no answer goes back in the box.
    c.giveBack = () => { const at = c.talk.findLastIndex((t) => t.from === 'person'); const [t] = c.talk.splice(at, 1); c.input = c.input.trim() ? `${t.text}\n${c.input}` : t.text; if (held) { c.offer = held; c.talk = c.talk.filter((x) => x !== skipped); } };
    const over = (message) => { if (seen()) keepPlace(render); else { refresh(); toast(message, { label: 'Show it', run: () => talks[which] && leave(() => showChat(which)) }); } };
    c.run = askClaude(job, {
      tick() { if (seen()) showDoing(c); },
      text(t) { c.text = t; const live = seen() && root.querySelector('.turn.live'); if (live) { live.textContent = t; live.hidden = !t; showDoing(c); toEnd(); } },
      failed(error) { c.run = null; c.error = error; c.giveBack(); over("Claude couldn't answer."); },
      done(a) {
        c.run = null;
        if (which === 'prompt') {
          const next = { body: a.prompt ?? was.body, title: a.title || was.title };
          if (next.body !== was.body || next.title !== was.title) { c.steps.push(next); c.undone = []; c.plain = false; }
          c.talk.push({ from: 'claude', text: a.reply || 'Done.' });
        } else {
          const found = a.found.map((x) => known.refs[x]).filter((id) => promptOf(id));
          const first = a.actions.length ? PLData.plan(lib, a.actions, known.refs, uid) : null;
          if (first) c.offer = { refs: known.refs, actions: a.actions, first: first.steps, on: first.steps.map((x) => x.ok) };
          c.talk.push({ from: 'claude', text: a.reply || (first ? 'Here is what I suggest.' : found.length ? 'Here is what I found.' : 'Done.'), found, sent: [a.reply, first && `Suggested steps: ${first.steps.map((x) => x.say).join('; ')}`].filter(Boolean).join('\n').slice(0, 4000) });
        }
        over('Claude answered.');
      },
    });
    render();
  }
  async function startOver() {
    const c = talks.library;
    if ((c.offer || c.input.trim()) && !await ask({ title: 'Start over?', more: c.offer ? "Claude's suggested steps haven't been done, and they will be gone." : 'The message you typed will be lost.', yes: 'Start over', no: 'Keep this chat' })) return;
    if (talks.library !== c || c.run) return;
    talks.library = null; showChat('library');
  }
  function stopChat() {
    const c = talks[chatting];
    if (!c.run?.stop()) return;
    c.run = null; c.giveBack();
    render();
    toast('Stopped. Your message is back in the box.');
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
      more: `You can't undo this.${rest ? ' Cancel does none of the steps.' : ''}\n\n${cuts.map((x) => `${x.say}.`).join('\n')}`,
      yes: rest ? `Delete and do the other ${rest === 1 ? 'step' : rest}` : 'Delete',
    };
  }
  async function doOffer() {
    const c = talks.library, o = c.offer;
    if (!o || o.busy) return;
    const moved = () => { o.busy = false; c.error = { message: 'Your library changed, so some of these steps are different now. Nothing was done. Look again, then go on.' }; keepPlace(render); };
    const plan = offerNow(o), says = told(plan), todo = plan.steps.filter((x) => x.ok);
    if (!todo.length) return;
    if (says !== o.shown) return moved();
    o.busy = true;
    const cuts = todo.filter((x) => x.deletes);
    if (cuts.length && !await ask(deleteQuestion(cuts, plan.gone.length, todo.length - cuts.length))) { o.busy = false; return; }
    const more = {}, back = {};
    try {
      for (const id of new Set(plan.renamed)) {
        const p = promptOf(id), old = await pastOf(id);
        if (!p || plan.gone.includes(id)) continue;
        const title = plan.lib.folders.flatMap((f) => f.prompts).find((x) => x.id === id).title;
        back[pastKey(id)] = old; more[pastKey(id)] = PLData.addVersion(old, p, { ...p, title }, Date.now());
      }
    } catch { o.busy = false; return toast(NOT_SAVED); }
    const last = offerNow(o);      // the library may have changed while the question was open
    if (told(last) !== says) return moved();
    const before = lib;
    if (!await commit((l) => { l.folders = last.lib.folders; }, more, last.gone.map(pastKey))) { o.busy = false; return; }
    const mark = changes;
    c.offer = null; c.error = null;
    c.talk.push({ from: 'note', text: `Done: ${todo.map((x) => x.say).join('; ')}.` });
    if (view === 'chat' && chatting === 'library') keepPlace(render); else refresh();
    toast(`Done. ${plural(todo.length, 'step')} finished.`, cuts.length ? undefined : { label: 'Undo', run: async () => {
      if (changes !== mark) return toast("Can't undo this now, because something was saved after it.");
      const empty = Object.keys(back).filter((k) => !back[k].length);
      if (!await commit((l) => { l.folders = before.folders; }, Object.fromEntries(Object.entries(back).filter(([, v]) => v.length)), empty)) return;
      c.talk.push({ from: 'note', text: 'You undid those steps.' });
      if (view === 'chat' && chatting === 'library') keepPlace(render); else refresh();
    } });
  }
  function dropOffer() { const c = talks.library; if (!c.offer || c.offer.busy) return; c.offer = null; c.error = null; c.talk.push({ from: 'note', text: 'Those steps were skipped. Nothing changed.' }); render(); }

  // Shows the end of the chat, but never scrolls past the newest question and the start of its answer.
  let stay = null;
  const toEnd = () => {
    const log = root.querySelector('.log'), asked = [...root.querySelectorAll('.turn.person')].at(-1);
    if (log) log.scrollTop = stay ?? Math.min(log.scrollHeight, asked ? asked.offsetTop - log.offsetTop - 12 : 1e9);
    stay = null;
  };
  const chatUses = () => (aiReady && !aiReady.ready ? '' : `Sends ${chatting === 'prompt' ? 'this prompt and chat' : 'this chat, your folder names, and the title, length, variable names and first 400 characters of each prompt'} to Claude, using your API key${aiReady?.model ? ` and ${aiReady.model}` : ''}.`);
  function drawOffer(c) {
    const o = c.offer, now = offerNow(o);
    o.shown = told(now);
    return h('div', { className: 'offer', role: 'group', 'aria-label': 'Suggested steps' }, h('b', {}, o.actions.length === 1 ? 'Claude suggests this step. Nothing has changed yet.' : 'Claude suggests these steps. Nothing has changed yet.'),
      now.all.map((x, i) => [h('label', { className: x.deletes ? 'del' : '' }, h('input', { type: 'checkbox', checked: o.on[i], disabled: !o.on[i] && !x.ok, on: { change: (e) => { o.on[i] = e.target.checked; c.error = null; stay = root.querySelector('.log').scrollTop; keepPlace(render); } }, id: `pl-step-${i}` }), h('span', {}, x.deletes ? h('b', {}, x.say) : x.say)),
        x.why && h('p', { className: 'why' }, `Can't be done: ${x.why}`), o.actions[i].do === 'make_prompt' && o.actions[i].text && h('details', { open: o.open?.[i] ?? o.actions.filter((a) => a.do === 'make_prompt').length <= 2, on: { toggle: (e) => { (o.open ??= {})[i] = e.target.open; } } }, h('summary', {}, 'Show the text'), h('pre', {}, o.actions[i].text))]));
  }
  function offerButtons(c) {
    const able = offerNow(c.offer).steps.filter((x) => x.ok).length;
    return h('div', { className: 'acts' }, btn(able === 1 ? 'Do this step' : `Do these ${able} steps`, doOffer, 'main', { disabled: !able }), btn("Don't do any", dropOffer));
  }
  function foundRow(id) {
    const p = promptOf(id), f = folderOf(id);
    if (!p) return null;
    const b = btn('', () => use(p), 'use');
    b.append(h('span', { className: 'title' }, p.title), h('small', {}, f.name));
    return h('div', { className: 'row' }, b, btn('Edit', () => startEdit(p, f.id), 'plain', { 'aria-label': `Edit ${p.title}` }));
  }
  function drawChat() {
    const c = talks[chatting], forPrompt = chatting === 'prompt', now = forPrompt ? nowOf(c) : null, changed = forPrompt && changedChat(c);
    const title = forPrompt ? `Chat about ${now.title.trim() ? `"${now.title.trim()}"` : 'this prompt'}` : 'Chat with your library';
    const ideas = forPrompt ? ['Make it shorter', 'Make it friendlier', 'Make it easier to follow'] : ['Tidy up my folders', 'Find a prompt about emails', 'Make a folder for blog posts'];
    const input = h('textarea', { id: 'pl-say', rows: 1, value: c.input, 'data-first': true, 'aria-label': 'Your message', placeholder: forPrompt ? 'What should change?' : 'What do you want to find, make or tidy up?', on: { input: () => { c.input = input.value; const i = root.querySelector('.ideas'); if (i) i.hidden = !!c.input.trim(); } } });
    const log = h('div', { className: 'log', tabIndex: -1 },
      c.talk.length ? null : [h('p', { className: 'turn note' }, forPrompt ? 'Say what you want changed. You see every change before anything is saved.' : 'Ask Claude to find, make, rename, move or tidy up prompts and folders. You see every step before anything changes.'),
        h('div', { className: 'ideas', hidden: !!c.input.trim() }, ideas.map((t) => btn(t, () => { c.input = t; render(); })))],
      c.talk.map((t) => [h('div', { className: `turn ${t.from}` }, t.text), t.found?.length > 0 && h('div', { className: 'found' }, t.found.map(foundRow))]),
      c.offer && drawOffer(c),
      c.run && [h('div', { className: 'turn claude live', hidden: !c.text }, c.text), h('div', { className: 'samplerow' }, h('span', { className: 'state', role: 'status' }, h('span', { className: 'dot' }), h('span', { className: 'doing' }, doingText(c))), btn('Stop', stopChat))],
      trouble(c.error),
      h('p', { className: 'turn note uses', style: 'font-size:13px' }, chatUses()));
    const talk = h('div', { className: 'talk' }, log, c.offer && offerButtons(c), h('div', { className: 'say' }, input, btn('Send', sayIt, (forPrompt && chatDirty(c)) || c.offer ? '' : 'main', { disabled: !!c.run })));
    let side = null;
    if (forPrompt) {
      const first = c.steps[0], lost = PLData.lostCodes(first.body, now.body), marks = changed && !c.plain;
      const diff = marks ? PLData.changes(first.body, now.body) : [], unseen = marks && now.body !== first.body && diff.every((p) => p.kind === 'same' || !/[^\s\p{C}]/u.test(p.text));
      const text = h('div', { className: 'preview', tabIndex: 0, 'aria-label': marks ? 'What changed' : 'The prompt now' }, marks ? diff.map((p) => (p.kind === 'same' ? p.text : h(p.kind === 'new' ? 'ins' : 'del', {}, p.text))) : now.body);
      side = h('section', { className: 'side' }, h('div', { className: 'sidehead' }, h('h3', {}, !changed ? 'Your prompt' : c.run ? 'Before this request. Not saved yet.' : marks ? 'What changed. Not saved yet.' : 'The new version. Not saved yet.'), changed && btn(marks ? 'Show the new version' : 'Show what changed', () => { c.plain = !c.plain; keepPlace(render); })),
        now.title !== first.title && h('p', { className: 'lostnote' }, `New title: ${now.title}`), unseen && h('p', { className: 'lostnote' }, 'Only spaces, line breaks or invisible characters changed.'), lost.length > 0 && h('p', { className: 'lostnote' }, `Removed or changed: ${lost.join(', ')}`), text);
    }
    setTimeout(() => { toEnd(); const at = side?.querySelector('ins,del'), box = side?.querySelector('.preview'); if (at && box) box.scrollTop = at.offsetTop - box.offsetTop - box.clientHeight / 4; }, 0);
    return [h('div', { className: 'top' }, h('h2', {}, title), h('span', { className: 'brand' }, 'Prompts Handled')),
      h('div', { className: `chat main-area${forPrompt ? ' split' : ''}` }, talk, side),
      h('div', { className: 'foot' }, c.run ? hint('Esc', 'Stop', stopChat) : hint('Esc', forPrompt ? 'Back to prompt' : 'Back to library', backFromChat), h('span', { className: 'typing' }, hint('Enter', 'Send', sayIt), hint('Shift+Enter', 'New line', newLine)),
        h('span', { className: 'push' }, forPrompt && c.steps.length > 1 && !c.run && btn('Undo last change', undoStep, 'plain'), forPrompt && c.undone?.length > 0 && !c.run && btn('Put it back', redoStep, 'plain'), forPrompt && chatDirty(c) && !c.run && btn(`Save (${isMac ? 'Cmd' : 'Ctrl'}+S)`, saveChat, 'main'),
          !forPrompt && c.talk.length > 0 && !c.run && btn('Start over', startOver, 'plain')))];
  }

  // ---------- earlier versions ----------
  async function pastOf(id) { return PLData.cleanVersions((await chrome.storage.local.get(pastKey(id)))[pastKey(id)]); }
  const pastLabel = () => `Earlier versions (${edit.past})`;
  function showPastButton() {
    const b = root.querySelector('.pastbtn');
    if (b) { b.textContent = pastLabel(); b.hidden = !edit.past; }
  }
  async function showPast(id) {
    let list;
    try { list = await pastOf(id); } catch { return toast('Refresh this page and try again.'); }
    if (!promptOf(id) || !list.length) return toLibrary();
    past = { id, list, at: 0 };
    edit = null; view = 'past';
    render();
  }
  const dateOf = (at) => new Date(at).toLocaleString([], { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
  function drawPast() {
    const now = promptOf(past.id), shown = past.list[past.at] ?? now;
    const item = (i, label) => btn(label, () => { past.at = i; render(); }, i === past.at ? 'on' : '', { tabIndex: i === past.at ? 0 : -1, 'aria-current': i === past.at ? 'true' : null });
    return [h('div', { className: 'browse main-area' },
      h('nav', { className: 'rail', 'aria-label': 'Versions' }, now && item(-1, 'Current version'), h('p', { className: 'cap' }, 'Earlier versions, by when they were replaced'), past.list.map((v, i) => item(i, dateOf(v.at)))),
      h('section', { className: 'pane' }, h('div', { className: 'bar' }, h('h2', {}, shown.title)), h('div', { className: 'oldtext', tabIndex: 0, 'aria-label': 'Prompt text' }, shown.body))),
    h('div', { className: 'foot' }, hint('Esc', 'Back to prompt', backToPrompt), h('span', {}, cap('Up'), cap('Down'), 'look through'),
      h('span', { className: 'push' }, past.at >= 0 && btn('Go back to this version', goBack, 'main')))];
  }
  const backToPrompt = () => { const f = folderOf(past.id), p = promptOf(past.id); past = null; if (p) startEdit(p, f.id); else toLibrary(); };
  // The version in use now joins the earlier versions, so going back never loses anything.
  async function goBack() {
    const { id, list, at } = past, chosen = list[at], now = promptOf(id);
    if (!now) { toast('That prompt was deleted in another tab.'); return toLibrary(); }
    if (!chosen || past.saving) return;
    past.saving = true;
    let latest;
    try { latest = await pastOf(id); } catch { past.saving = false; return toast(NOT_SAVED); }
    const ok = await commit((l) => { Object.assign(l.folders.flatMap((f) => f.prompts).find((p) => p.id === id), { title: chosen.title, body: chosen.body }); },
      { [pastKey(id)]: PLData.addVersion(latest, now, chosen, Date.now()) });
    if (past) past.saving = false;
    if (!ok) return;
    for (const k of [...typed.keys()]) if (k.startsWith(`${id}|`)) typed.delete(k);
    if (view === 'past') backToPrompt();
    toast('Done. The version you replaced is in Earlier versions.');
  }

  // ---------- changes ----------
  async function change(run, gone) {
    const saving = commit(run, {}, gone);
    const show = () => { if (view !== 'closed') { dropChat(edit); edit = null; view = 'browse'; render(); } };
    show();
    if (!await saving) show();
  }
  async function deletePrompt(id) {
    if (!promptOf(id)) return toLibrary();
    const { title } = promptOf(id);
    if (!await ask({ title: `Delete "${title}"?`, more: "This prompt will be gone for good. You can't undo this.", yes: 'Delete prompt' })) return;
    change((l) => { for (const f of l.folders) f.prompts = f.prompts.filter((x) => x.id !== id); }, [pastKey(id)]);
  }
  async function deleteFolder({ id, name, prompts }) {
    const n = prompts.length, some = `${n} ${n === 1 ? 'prompt' : 'prompts'}`;
    const ok = await ask({
      title: `Delete the "${name}" folder?`,
      more: n ? `The ${some} inside will be deleted too. You can't undo this.` : 'This folder is empty.',
      yes: 'Delete folder',
    });
    if (ok) change((l) => { l.folders = l.folders.filter((x) => x.id !== id); }, prompts.map((p) => pastKey(p.id)));
  }
  function movePrompt(id, toFolder, beforeId) {
    if (id === beforeId || !promptOf(id)) return;
    promptId = id;
    change((l) => {
      const from = l.folders.find((f) => f.prompts.some((p) => p.id === id)), to = l.folders.find((f) => f.id === toFolder);
      if (!to) return;
      const p = from.prompts.find((x) => x.id === id);
      from.prompts = from.prompts.filter((x) => x !== p);
      const at = to.prompts.findIndex((x) => x.id === beforeId);
      to.prompts.splice(at < 0 ? to.prompts.length : at, 0, p);
    });
  }
  function moveFolder(id, beforeId) {
    const known = (x) => lib.folders.some((f) => f.id === x);
    if (id === beforeId || !known(id) || !known(beforeId)) return;
    change((l) => {
      const f = l.folders.find((x) => x.id === id);
      l.folders = l.folders.filter((x) => x !== f);
      l.folders.splice(l.folders.findIndex((x) => x.id === beforeId), 0, f);
    });
  }
  function addFolder() {
    const f = { id: uid(), name: 'New folder', prompts: [] };
    folderId = f.id;
    commit((l) => { l.folders.push(f); });
    render(); renameFolder(f);
  }
  function renameFolder(f) {
    const input = h('input', { value: f.name, 'aria-label': 'Folder name', className: 'rename', style: 'margin:0;flex:1', on: { blur: () => finishRename(f.id, input) } });
    root.querySelector('.bar h2')?.replaceWith(input);
    input.focus(); input.select();
  }
  function finishRename(id, input) {
    if (input.done) return;
    input.done = true;
    const f = lib.folders.find((x) => x.id === id);
    const name = input.value.trim();
    if (f && name && name !== f.name) commit((l) => { l.folders.find((x) => x.id === id).name = name; });
    // Wait a beat so a click that caused the blur still lands on its button.
    setTimeout(() => { const now = root.querySelector('.rename'); if (view === 'browse' && !menu && (!now || now === input || root.activeElement !== now)) render(); }, 150);      // another name box that is being typed in stays
  }

  let dragging = null;
  function dragSource(el, kind, id) {
    el.addEventListener('dragstart', (e) => { dragging = { kind, id }; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', ''); });
    el.addEventListener('dragend', () => { dragging = null; });
  }
  function dropTarget(el, cls, run) {
    el.addEventListener('dragover', (e) => { if (dragging) { e.preventDefault(); el.classList.add(cls); } });
    el.addEventListener('dragleave', () => el.classList.remove(cls));
    el.addEventListener('drop', (e) => { e.preventDefault(); el.classList.remove(cls); if (dragging) run(dragging.kind, dragging.id); });
  }

  function openSettings() {
    if (view !== 'voice') close();      // a half-made voice stays on screen; everything else is kept anyway
    try { chrome.runtime.sendMessage({ type: 'open-settings' }).catch(() => toast('To finish the update, open chrome://extensions and click the round arrow on Prompts Handled. Then refresh this page.')); }
    catch { toast('The extension was updated. Refresh this page and try again.'); }
  }
  async function backup() {
    let all;
    try { all = await chrome.storage.local.get(null); all.library = PLData.cleanLibrary(all.library); } catch { return toast('Refresh this page and try again.'); }
    const versions = {};
    for (const p of all.library.folders.flatMap((f) => f.prompts)) { const v = PLData.cleanVersions(all[pastKey(p.id)]); if (v.length) versions[p.id] = v; }
    const url = URL.createObjectURL(new Blob([JSON.stringify(PLData.makeBackup(all.library, all.voices ?? [], versions), null, 2)], { type: 'application/json' }));
    const d = new Date();
    h('a', { href: url, download: `Prompts Handled Backup ${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.json` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
  const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
  async function restore(file) {
    if (!file) return;
    let got;
    try { got = PLData.readBackup(JSON.parse(await file.text()), uid, lib.openKey); } catch { return toast("That file isn't a Prompts Handled backup, so nothing was changed."); }
    const n = got.folders.flatMap((f) => f.prompts).length, here = plural(allPrompts().length, 'prompt');
    const more = got.voices ? `It has ${plural(n, 'prompt')} and ${plural(got.voices.length, 'voice')}. They replace the ${here} and ${plural(voices.length, 'voice')} here now.`
      : `It has ${plural(n, 'prompt')}, which replace the ${here} here now.${voices.length ? ' It was made before voices, so your voices stay.' : ''}`;
    if (!await ask({ title: 'Restore this backup?', more, yes: 'Restore backup' })) return;
    try {
      // What is on screen counts, in case the storage was emptied while this tab was open.
      const before = { ...await chrome.storage.local.get(null), library: lib, voices, voiceId };
      const pastIn = (all) => Object.keys(all).filter((k) => k.startsWith('versions:'));
      const kept = Object.fromEntries(pastIn(before).map((k) => [k.slice(9), PLData.cleanVersions(before[k])]));
      const next = Object.fromEntries(Object.entries(PLData.mergeVersions(got, lib, kept, Date.now())).map(([id, v]) => [pastKey(id), v]));
      const library = { version: 1, openKey: got.openKey ?? lib.openKey, folders: got.folders };
      const taken = new Set([library.openKey, ...got.folders.flatMap((f) => f.prompts.map((p) => p.key))]);
      const nextVoices = got.voices ?? voices.map((v) => (taken.has(v.key) ? { ...v, key: null } : v));
      const nextVoice = nextVoices.some((v) => v.id === voiceId) ? voiceId : null;
      const swap = async (items, gone) => {
        if (!await write(items, gone)) return false;
        take(items);
        if (view !== 'closed') { dropChat(edit); edit = null; voiceEdit = null; view = 'browse'; render(); }
        return true;
      };
      if (!await swap({ library, voices: nextVoices, voiceId: nextVoice, ...next }, pastIn(before).filter((k) => !(k in next)))) return;
      const mark = changes;
      toast('Backup restored.', { label: 'Undo', run: () => {
        const items = Object.fromEntries(Object.entries(before).filter(([k]) => ['library', 'voices', 'voiceId'].includes(k) || k.startsWith('versions:')));
        if (changes !== mark) return toast("Can't undo the restore now, because something was saved after it.");
        const pick = (items.voices ?? []).some((v) => v.id === voiceId) ? voiceId : items.voiceId ?? null;
        leave(() => swap({ voices: [], ...items, voiceId: pick }, Object.keys(next).filter((k) => !(k in before))));
      } });
    } catch (e) { console.warn('[Prompts Handled]', e); toast('The backup could not be restored. Refresh this page and try again.'); }
  }

  // ---------- keyboard ----------
  function startCapture(target, done) { capture = { target, done }; render(); root.querySelector('.listen')?.focus(); }
  function stopCapture() { capture = null; render(); }

  function onKey(e) {
    const inside = view !== 'closed';
    if (inside) { held.delete(e.code); held.add(e.code); }      // last in line, so close() knows which key it was
    if (!lib || e.isComposing) { if (inside) e.stopImmediatePropagation(); return; }
    const combo = comboOf(e);

    if (!inside) {
      // The key that closed the library must not run on into Claude's box when it is held or tapped twice. There, Enter sends.
      const quick = e.code === closedBy && performance.now() - closedAt < 400;
      const swallow = () => { e.preventDefault(); e.stopImmediatePropagation(); };
      if (e.repeat) { if (held.has(e.code)) swallow(); return; }
      held.delete(e.code);
      if (!combo) return;
      const hit = combo === lib.openKey ? () => open() : (() => {
        const p = allPrompts().find((x) => x.key === combo), v = voices.find((x) => x.key === combo);
        return p ? () => use(p) : v && (() => pickVoice(v.id));
      })();
      if (hit) { swallow(); held.add(e.code); hit(); } else if (quick) { swallow(); held.add(e.code); closedAt = performance.now(); }
      return;
    }

    // While the library is open, its keys never reach Claude's page.
    e.stopImmediatePropagation();
    if (!e.repeat) carried.delete(e.code);
    else if (carried.has(e.code)) return e.preventDefault();
    const stop = () => e.preventDefault();

    if (answer) {
      if (e.key === 'Escape') { stop(); if (!e.repeat) answer(false); }
      else if (/^(ArrowUp|ArrowDown|Page|Home|End)/.test(e.key) && root.activeElement?.id === 'pl-ask-more') return;      // scrolls a long list
      else if (/^Arrow/.test(e.key)) { stop(); [...askBox.querySelectorAll('button')].find((b) => b !== root.activeElement)?.focus(); }
      else if (!['Tab', 'Enter', ' '].includes(e.key) || e.repeat) stop();
      return;
    }

    if (capture) {
      stop();
      if (e.key === 'Escape') return stopCapture();
      if (!combo) return;
      const problem = comboProblem(combo, { open: 'open', voice: voiceEdit?.id, prompt: edit?.id }[capture.target]);
      if (problem) return toast(problem);
      if (toastEl.matches(':popover-open')) toastEl.hidePopover();
      const { done } = capture; capture = null;
      return done(combo);
    }
    if (combo === lib.openKey) { stop(); return leave(close); }

    const active = root.activeElement;
    const mainMod = isMac ? e.metaKey : e.ctrlKey;

    if (menu || picking()) {
      const letter = e.ctrlKey || e.metaKey || e.altKey ? null : /^[a-z]$/i.test(e.key) ? e.key.toLowerCase() : e.code.match(/^Key([A-Z])$/)?.[1].toLowerCase();
      if (e.key === 'Escape') { stop(); return menu ? closeMenu() : toLibrary(); }
      if (combo === MENU_KEY && menu) { stop(); return closeMenu(); }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        stop();
        const all = [...(menu ?? root.querySelector('.form')).querySelectorAll('.vpick')], i = all.indexOf(active);
        return all[(i + (e.key === 'ArrowDown' ? 1 : all.length - 1 + (i < 0))) % all.length]?.focus();
      }
      if (letter) { stop(); if (!e.repeat) (menu ?? root.querySelector('.form')).querySelectorAll('.vrow .vpick')[PROMPT_KEYS.indexOf(letter)]?.click(); return; }
      if (menu && ['Tab', 'Enter', ' '].includes(e.key)) return;
    }
    if (view === 'browse' || view === 'fill') {
      const own = view === 'browse' && allPrompts().some((p) => p.key === combo);
      if (combo === MENU_KEY && !own) { stop(); return openMenu(); }
      const v = combo && !own && !active?.classList.contains('rename') && voices.find((x) => x.key === combo);
      if (v) { stop(); if (!e.repeat) pickVoice(v.id); return; }
      if (menu) return stop();
    }

    if (view === 'fill') {
      if (picking()) return;
      if (e.key === 'Enter' && e.repeat) return stop();
      if (e.key === 'Escape') { stop(); toLibrary(); return; }
      if (e.key !== 'Enter' || e.shiftKey || active?.tagName === 'BUTTON') return;
      stop();
      if (e.repeat) return;
      if (mainMod) finishFill(); else nextField();
      return;
    }

    if (view === 'edit') {
      if (e.key === 'Escape') { stop(); leave(); }
      else if (mainMod && (e.code === 'KeyS' || e.key === 'Enter')) { stop(); if (!e.repeat) saveEdit(); }
      return;
    }
    if (view === 'voice') {
      if (e.key === 'Escape') { stop(); leave(fromVoiceForm); }
      else if (mainMod && (e.code === 'KeyS' || e.key === 'Enter')) { stop(); if (!e.repeat) saveVoice(); }
      return;
    }
    if (view === 'ai') {
      if (e.key === 'Escape') { stop(); if (e.repeat) return; if (ai.run) stopAi(); else backFromAi(); }
      else if (e.key === 'Enter' && (mainMod || e.repeat)) { stop(); if (!e.repeat && !ai.run) runAi(); }
      else if (e.key === 'Enter' && !e.shiftKey && active?.classList.contains('field')) { stop(); nextAnswer(); }
      return;
    }
    if (view === 'chat') {
      if (e.key === 'Escape') { stop(); if (e.repeat) return; if (talks[chatting].run) stopChat(); else backFromChat(); }
      else if (mainMod && e.code === 'KeyS') { stop(); if (!e.repeat && chatting === 'prompt') saveChat(); }
      else if (e.key === 'Enter' && e.repeat) stop();
      else if (e.key === 'Enter' && !e.shiftKey && active?.id === 'pl-say') { stop(); sayIt(); }
      return;
    }
    if (view === 'past') {
      if (e.key === 'Escape') { stop(); backToPrompt(); }
      else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !active?.classList.contains('oldtext')) {
        stop();
        past.at = Math.max(promptOf(past.id) ? -1 : 0, Math.min(past.list.length - 1, past.at + (e.key === 'ArrowDown' ? 1 : -1)));
        render();
      }
      return;
    }

    // Browse
    if (active?.classList.contains('rename')) {
      if (e.key === 'Enter' || e.key === 'Escape') { stop(); if (e.key === 'Escape') active.value = ''; finishRename(folderId, active); }
      return;
    }
    if (e.key === 'Escape') { stop(); return close(); }
    const direct = combo && allPrompts().find((p) => p.key === combo);
    if (direct) { stop(); return use(direct); }
    if (e.ctrlKey || e.metaKey) return;
    const folder = currentFolder();
    if (/^Arrow/.test(e.key)) {
      stop();
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        const n = folder?.prompts.length;
        if (!n) return;
        const i = folder.prompts.findIndex((p) => p.id === promptId);
        promptId = folder.prompts[(i + (e.key === 'ArrowDown' ? 1 : n - 1)) % n].id;
      } else {
        const n = lib.folders.length;
        if (!n) return;
        folderId = lib.folders[(lib.folders.indexOf(folder) + (e.key === 'ArrowRight' ? 1 : n - 1)) % n].id; promptId = null;
      }
      render();
      root.querySelector('.row.sel')?.scrollIntoView({ block: 'nearest' });
      return;
    }
    if (e.repeat) return;
    const digit = e.code.match(/^(?:Digit|Numpad)([1-9])$/)?.[1];
    if (digit) { stop(); const f = lib.folders[digit - 1]; if (f) { folderId = f.id; promptId = null; render(); } return; }
    const letter = /^[a-z]$/i.test(e.key) ? e.key.toLowerCase() : e.code.match(/^Key([A-Z])$/)?.[1].toLowerCase();
    if (letter) { stop(); const p = folder?.prompts[PROMPT_KEYS.indexOf(letter)]; if (p) use(p); }
  }
  addEventListener('keydown', onKey, true);
  addEventListener('keyup', (e) => { held.delete(e.code); carried.delete(e.code); }, true);
  addEventListener('blur', () => held.clear());
  // Typing and pasting inside the library stays inside the library.
  addEventListener('paste', (e) => {
    if (view !== 'browse' || capture || menu || answer || root.activeElement?.tagName === 'INPUT') return;
    e.preventDefault();
    e.stopImmediatePropagation();
    addCopied(e.clipboardData.getData('text/plain'));
  }, true);
  for (const type of ['keyup', 'keypress', 'paste', 'copy', 'cut', 'beforeinput']) {
    addEventListener(type, (e) => { if (view !== 'closed' && e.composedPath().includes(host)) e.stopImmediatePropagation(); }, true);
  }
  for (const type of ['input', 'change', 'click', 'mousedown', 'pointerdown', 'dragstart', 'dragover', 'dragenter', 'drop', 'focusin', 'focusout']) {
    host.addEventListener(type, (e) => e.stopPropagation());
  }

  chrome.runtime.onMessage.addListener((m) => { if (m.type === 'open-library') (view === 'closed' ? open() : leave(close)); });
})();
