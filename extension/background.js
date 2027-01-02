importScripts('variables.js', 'data.js', 'keystore.js', 'claude.js', 'prompter.js', 'backup.js');

// Toolbar button: always ends with the library open, whichever tab it was clicked on.
const HOME = 'https://claude.ai/';
const openSoon = (id) => chrome.storage.session.set({ [`open:${id}`]: Date.now() });      // the page asks for this once it has loaded
async function showIn(tab) {
  try { await chrome.tabs.sendMessage(tab.id, { type: 'open-library' }); }
  catch { await openSoon(tab.id); await chrome.tabs.reload(tab.id); }      // open since before the extension was installed or updated
}
async function newTab() { const tab = await chrome.tabs.create({ url: `${HOME}new` }); await openSoon(tab.id); }
let pressed = 0;
chrome.action.onClicked.addListener(async (tab) => {
  if (Date.now() - pressed < 500) return;      // the second half of a double click
  pressed = Date.now();
  if (tab.url?.startsWith(HOME)) return showIn(tab);
  const open = (await chrome.tabs.query({ url: `${HOME}*` })).sort((a, b) => (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0))[0];
  if (!open) return newTab();
  await chrome.tabs.update(open.id, { active: true });
  await chrome.windows.update(open.windowId, { focused: true });
  // Only ever opens here: clicking from another tab must not close a library that was left open.
  try { await chrome.tabs.sendMessage(open.id, { type: 'open-library', stay: true }); } catch { await openSoon(open.id); await chrome.tabs.reload(open.id); }
});
chrome.runtime.onInstalled.addListener(({ reason }) => { if (reason === 'install') newTab(); });

const SETTINGS = chrome.runtime.getURL('settings.html');
// Only the extension's own settings page may do anything with the key. Requests from a web page are refused.
const fromSettings = (s) => s.id === chrome.runtime.id && s.origin === new URL(SETTINGS).origin && s.url?.split(/[?#]/)[0] === SETTINGS;

// The library, on claude.ai's own page and not in a frame inside another one.
const fromLibrary = (s) => s?.id === chrome.runtime.id && s.origin === 'https://claude.ai' && s.frameId === 0;

const isModel = (id) => typeof id === 'string' && Object.hasOwn(Claude.MODELS, id);
async function currentModel() {
  const model = await KeyStore.model();
  return isModel(model) ? model : Claude.DEFAULT_MODEL;
}
const isLevel = (id) => typeof id === 'string' && Object.hasOwn(Claude.LEVELS, id);
async function currentLevel() {
  const level = await KeyStore.level();
  return isLevel(level) ? level : Claude.DEFAULT_LEVEL;
}
const listed = (all) => Object.entries(all).map(([id, x]) => ({ id, ...x }));
// What the library may know: whether the AI features can be used, which Claude is picked and how hard it thinks. Nothing more about the key.
async function aiState() {
  const [ending, model, level, agreed] = await Promise.all([KeyStore.ending(), currentModel(), currentLevel(), KeyStore.agreed()]);
  return { ok: true, ready: !!ending, model: Claude.MODELS[model].name, modelId: model, models: listed(Claude.MODELS), level, levels: listed(Claude.LEVELS), agreed };
}
// The whole key never goes into an answer, only its last four characters.
const state = async () => ({ ok: true, ending: await KeyStore.ending(), model: await currentModel() });

function keyProblem(key) {
  if (!key) return 'Paste your key first.';
  if (/^sk-ant-oat/.test(key)) return "That's a Claude sign-in token, not an API key. Follow the steps below to make a key.";
  if (/^sk-ant-admin/.test(key)) return "That's an admin key, which can't be used here. Make an ordinary API key with the steps below.";
  if (!/^sk-ant-[\w-]{20,490}$/.test(key)) return "That doesn't look like a whole Claude API key. They start with sk-ant-. Copy it again and paste it here. If you can't see it anymore, make a new one with the steps below.";
  return null;
}

// Lets every open settings tab know, so they never disagree.
const tabs = new BroadcastChannel('prompts-handled-settings');
const tellTabs = () => tabs.postMessage('changed');

// ---------- the backup file ----------
// One save at a time, so two can't get in each other's way.
let line = Promise.resolve();
const inLine = (work) => (line = line.then(work, work));
// Saves when there is something new. Also finds out whether Chrome still lets us and whether the file is still there, so what people read about it is true.
const saveBackup = (turnOn = false, before = false) => inLine(async () => {
  const { backup: was = {}, library } = await chrome.storage.local.get(['backup', 'library']);
  if ((!was.on && !turnOn) || !Array.isArray(library?.folders)) return was;
  return BackupFile.save(await BackupFile.handle().catch(() => null), before);
});
// Changes that come quickly after each other become one save.
let soon;
const saveSoon = (ms = 3000) => { clearTimeout(soon); soon = setTimeout(saveBackup, ms); };
chrome.storage.onChanged.addListener((c, area) => { if (area === 'local' && Object.keys(c).some((k) => k === 'library' || k === 'voices' || k.startsWith('versions:'))) saveSoon(); });
// Chrome may have been closed before the last save.
chrome.runtime.onStartup.addListener(() => saveSoon());
chrome.runtime.onInstalled.addListener(() => saveSoon());

const SETTINGS_ACTIONS = {
  // The settings page was opened, or Chrome just let us. `on` turns it on.
  async 'backup-save'({ on }) { return { ok: true, backup: await saveBackup(on === true) }; },
  // The file and the way to it stay, so it can be turned on again.
  'backup-off': () => inLine(async () => { const { backup: was = {} } = await chrome.storage.local.get('backup'), backup = { ...was, on: false, problem: undefined }; await chrome.storage.local.set({ backup }); return { ok: true, backup }; }),
  // Without "Allow on every visit", Chrome takes access away when this page closes. Looking right after that shows it in the library at once, not at the next change.
  async 'settings-closed'() { saveSoon(1500); return { ok: true }; },
  'settings-get': state,
  async 'key-save'({ key }) {
    key = String(key ?? '').trim();
    const problem = keyProblem(key);
    if (problem) return { ok: false, message: problem };
    await KeyStore.save(key);
    tellTabs();
    return { ok: true, ending: key.slice(-4), model: await currentModel().catch(() => Claude.DEFAULT_MODEL) };
  },
  async 'key-remove'() { await KeyStore.remove(); tellTabs(); return state(); },
  async 'model-set'({ model }) {
    if (!isModel(model)) return { ok: false, message: 'Pick one of the models shown.' };
    await KeyStore.setModel(model);
    tellTabs();
    return state();
  },
  async 'key-test'() {
    let key;
    try { key = await KeyStore.read(); }
    catch (e) { if (e.message !== 'damaged') throw e; return { ok: false, code: 'lost', message: "Your saved key can't be read anymore. Paste it again, or make a new one." }; }
    if (!key) return { ok: false, code: 'none', message: 'There is no key saved. Paste one first.' };
    const model = await currentModel();
    const got = await Claude.test({ key, model, signal: AbortSignal.timeout(25000) });
    return got.ok ? { ok: true, message: `Your key works with ${Claude.MODELS[model].name}. You're all set.` } : got;
  },
};

chrome.runtime.onMessage.addListener((m, sender, reply) => {
  if (sender.id !== chrome.runtime.id) return;
  if (m?.type === 'loaded') {
    const at = `open:${sender.tab?.id}`;
    chrome.storage.session.get(at).then(async (got) => { await chrome.storage.session.remove(at); reply({ open: Date.now() - (got[at] ?? 0) < 60000 }); }, () => reply({ open: false }));
    return true;
  }
  // Back up now, in the library. It gets to know how that went, and nothing about the file but its name.
  if (m?.type === 'backup-now') { if (!fromLibrary(sender)) { reply({ ok: false }); return; } saveBackup(false, m.before === true).then((b) => reply({ ok: !!b.on && !b.problem, name: b.name }), () => reply({ ok: false })); return true; }
  // `backup`: the settings page starts at the backup, also when it is open already.
  if (m?.type === 'open-settings') { (m.backup ? chrome.storage.session.set({ toBackup: Date.now() }) : Promise.resolve()).finally(() => chrome.runtime.openOptionsPage()); reply({ ok: true }); return; }
  if (m?.type === 'ai-ready') { aiState().then(reply, () => reply({ ok: false })); return true; }
  // Switching the model or the thinking level in a chat. These are the only things the library can change besides the OK below: one of our own models or levels, and never the key.
  if (m?.type === 'ai-model') {
    if (!fromLibrary(sender) || !isModel(m.model)) { reply({ ok: false }); return; }
    KeyStore.setModel(m.model).then(() => { tellTabs(); return aiState(); }).then(reply, () => reply({ ok: false }));
    return true;
  }
  if (m?.type === 'ai-level') {
    if (!fromLibrary(sender) || !isLevel(m.level)) { reply({ ok: false }); return; }
    KeyStore.setLevel(m.level).then(aiState).then(reply, () => reply({ ok: false }));
    return true;
  }
  // The person read what gets sent to Claude and said yes.
  if (m?.type === 'ai-agree') { KeyStore.agree().then(() => reply({ ok: true }), () => reply({ ok: false })); return true; }
  if (!Object.hasOwn(SETTINGS_ACTIONS, m?.type)) return;
  if (!fromSettings(sender)) { reply({ ok: false, message: 'Not allowed.' }); return; }
  SETTINGS_ACTIONS[m.type](m).then(reply, () => reply({ ok: false, message: "Chrome couldn't open the place where your key is kept. Close Chrome completely, open it again and try once more." }));
  return true;
});

// Everything that asks Claude something: Create, Improve, and the chats about a prompt, the library and a business. The library opens a connection for each request. Closing it stops the request.
// It can only send the fields that Prompter.readJob() lets through: the instructions and the limits are decided here, and the model and the thinking level are the ones that were saved.
const busyTabs = new Map();       // how many requests each tab has running. Three at most, so nothing can run up a bill
const MOST = 3;
chrome.runtime.onConnect.addListener((port) => {
  const s = port.sender;
  if (port.name !== 'ai' || !fromLibrary(s)) return port.disconnect();
  const stop = new AbortController();
  let begun = false, sent = 0, beat;
  const tell = (m) => { if (!stop.signal.aborted) try { port.postMessage(m); } catch { stop.abort(); } };
  const free = () => { clearInterval(beat); if (begun === 'mine') { begun = true; const n = busyTabs.get(s.tab.id) - 1; if (n > 0) busyTabs.set(s.tab.id, n); else busyTabs.delete(s.tab.id); } };
  port.onDisconnect.addListener(() => { free(); stop.abort(); });
  port.onMessage.addListener(async (raw) => {
    if (begun) return;
    begun = true;
    const end = (m) => { free(); tell(m); };
    const job = Prompter.readJob(raw);
    if (!job) return end({ type: 'failed', code: 'other', message: 'There is nothing to send yet, or it is too long.' });
    if (busyTabs.get(s.tab?.id) >= MOST) return end({ type: 'failed', code: 'other', message: 'Claude is already working on three things in this tab. Wait for one to finish, then try again.' });
    begun = 'mine'; busyTabs.set(s.tab.id, (busyTabs.get(s.tab.id) ?? 0) + 1);
    // Chrome stops a background script that looks idle, so show a sign of life while waiting.
    beat = setInterval(() => tell({ type: 'beat' }), 15000);
    try {
      let key;
      try { key = await KeyStore.read(); }
      catch (e) { if (e.message !== 'damaged') throw e; return end({ type: 'failed', code: 'no-key', message: "Your saved key can't be read anymore. Open Settings and paste it again." }); }
      if (!key) return end({ type: 'failed', code: 'no-key', message: 'Add your Claude API key in Settings first.' });
      if (!await KeyStore.agreed()) return end({ type: 'failed', code: 'ask-first', message: 'Nothing was sent. Try again, and you will first see what gets sent to Claude.' });
      const got = await Claude.run({
        key, model: await currentModel(), ...Prompter.build(job, await currentLevel()), signal: stop.signal,
        onText(text) {
          const now = Date.now();
          if (text && now - sent < 120) return;
          sent = now;
          tell({ type: 'progress', text: Prompter.soFar(text, job.mode, job) });
        },
        onStep: (step) => tell({ type: 'step', step }),
      });
      if (!got.ok) return end({ type: 'failed', code: got.code, message: got.message, ref: got.ref });
      const answer = Prompter.readAnswer(got.text, job, got.pages);
      end(answer ? { type: 'done', answer } : { type: 'failed', code: 'other', message: "Claude's answer couldn't be used. Try again." });
    } catch { end({ type: 'failed', code: 'other', message: 'Something went wrong in the extension. Try again.' }); }
  });
});
