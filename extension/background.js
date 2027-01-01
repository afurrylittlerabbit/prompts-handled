importScripts('keystore.js', 'claude.js', 'prompter.js');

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
// What the library may know: whether the AI features can be used, and which Claude is picked. Nothing more about the key.
async function aiState() {
  const [ending, model, agreed] = await Promise.all([KeyStore.ending(), currentModel(), KeyStore.agreed()]);
  return { ok: true, ready: !!ending, model: Claude.MODELS[model].name, modelId: model, models: Object.entries(Claude.MODELS).map(([id, m]) => ({ id, ...m })), agreed };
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

const SETTINGS_ACTIONS = {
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
  if (m?.type === 'open-settings') { chrome.runtime.openOptionsPage(); reply({ ok: true }); return; }
  if (m?.type === 'ai-ready') { aiState().then(reply, () => reply({ ok: false })); return true; }
  // Switching the model in a chat. This is the only thing the library can change besides the OK below: one of our own models, and never the key.
  if (m?.type === 'ai-model') {
    if (!fromLibrary(sender) || !isModel(m.model)) { reply({ ok: false }); return; }
    KeyStore.setModel(m.model).then(() => { tellTabs(); return aiState(); }).then(reply, () => reply({ ok: false }));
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
// It can only send the fields that Prompter.readJob() lets through: the instructions and the limits are decided here, and the model is the one that was saved.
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
        key, model: await currentModel(), ...Prompter.build(job), signal: stop.signal,
        onText(text) {
          const now = Date.now();
          if (text && now - sent < 120) return;
          sent = now;
          tell({ type: 'progress', text: Prompter.soFar(text, job.mode) });
        },
        onStep: (step) => tell({ type: 'step', step }),
      });
      if (!got.ok) return end({ type: 'failed', code: got.code, message: got.message, ref: got.ref });
      const answer = Prompter.readAnswer(got.text, job, got.pages);
      end(answer ? { type: 'done', answer } : { type: 'failed', code: 'other', message: "Claude's answer couldn't be used. Try again." });
    } catch { end({ type: 'failed', code: 'other', message: 'Something went wrong in the extension. Try again.' }); }
  });
});
