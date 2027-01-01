// What the two backup tests share. Chrome's file windows and its question can't be opened by a test, so stand-ins answer for them.
// The files are real, in the browser's own private folder. Like Chrome's Save window, the stand-in empties a file that is already there.
const { withLibrary, BUSINESS } = require('./helpers.cjs');
const P = (id, title, body = `${title} text.`) => ({ id, title, body, key: null }), DAY = 86400000;
const lib = (...prompts) => ({ version: 2, openKey: 'Alt+KeyQ', folders: [{ id: 'f', name: 'Work', prompts }] });
const own = (more = {}) => ({ seed: { voices: [BUSINESS], voiceId: 'v1', library: lib(P('a', 'Quote'), P('b', 'Review')), ...more } });

function windows() {
  const set = (k) => JSON.parse(localStorage.getItem(k) ?? 'null'), cancel = () => { throw new DOMException('The user aborted a request.', 'AbortError'); };
  window.showSaveFilePicker = async (o) => {
    localStorage.setItem('asked', JSON.stringify({ name: o.suggestedName, startIn: typeof o.startIn === 'string' ? o.startIn : o.startIn.name }));
    if (!navigator.userActivation.isActive) throw new DOMException('no click', 'SecurityError');
    if (set('cancel')) cancel();
    const h = await (await navigator.storage.getDirectory()).getFileHandle(set('pick') ?? o.suggestedName, { create: true });
    await (await h.createWritable()).close();      // emptied at once
    return h;
  };
  window.showOpenFilePicker = async () => { if (set('cancel')) cancel(); return [await (await navigator.storage.getDirectory()).getFileHandle(set('pick'))]; };
  // Chrome's answer counts for the whole extension.
  FileSystemFileHandle.prototype.requestPermission = async () => { const said = set('answer') ?? 'granted'; await chrome.storage.session.set({ ACCESS: said, questions: ((await chrome.storage.session.get('questions')).questions ?? 0) + 1 }); return said; };
}
// Adds what these tests need: the settings page with the stand-ins, and the files.
async function tools(r) {
  await r.sw.evaluate(() => {
    FileSystemFileHandle.prototype.queryPermission = async () => (await chrome.storage.session.get('ACCESS')).ACCESS ?? 'granted';
    const real = FileSystemFileHandle.prototype.createWritable; globalThis.WRITES = 0;
    FileSystemFileHandle.prototype.createWritable = function (...a) { if (globalThis.FULL) throw new DOMException('full', 'QuotaExceededError'); globalThis.WRITES++; return real.apply(this, a); };
  });
  const t = {
    async settings() { const s = await r.ctx.newPage(); s.on('pageerror', (e) => r.errors.push(String(e))); await s.addInitScript(windows); await s.goto(`chrome-extension://${r.sw.url().split('/')[2]}/settings.html`); await s.locator('#backup').waitFor(); await s.waitForTimeout(200); return s; },
    set: (s, more) => s.evaluate((m) => { for (const [k, v] of Object.entries(m)) localStorage.setItem(k, JSON.stringify(v)); }, more),
    files: () => r.sw.evaluate(async () => { const all = {}; for await (const [name, h] of (await navigator.storage.getDirectory()).entries()) { const text = await (await h.getFile()).text(); all[name] = text ? JSON.parse(text) : ''; } return all; }),
    put: (name, data) => r.sw.evaluate(async ([name, text]) => { const h = await (await navigator.storage.getDirectory()).getFileHandle(name, { create: true }), w = await h.createWritable(); await w.write(text); await w.close(); globalThis.WRITES--; }, [name, typeof data === 'string' ? data : JSON.stringify(data)]),
    access: (said) => r.sw.evaluate((ACCESS) => chrome.storage.session.set({ ACCESS }), said),
    status: async () => (await r.store()).backup,
    // Waits for the grouped save.
    saved: () => r.wait(3700),
    writes: () => r.sw.evaluate(() => globalThis.WRITES),
    async setUp() { const s = await t.settings(); await s.getByRole('button', { name: 'Choose where to save' }).click(); await s.getByText('Last backup:').waitFor(); await s.waitForTimeout(300); return s; },
    add: (title) => r.sw.evaluate(async (p) => { const { library } = await chrome.storage.local.get('library'); library.folders[0].prompts.push(p); await chrome.storage.local.set({ library }); }, P(title, title)),
  };
  return t;
}
const withBackup = (options, run) => withLibrary(options, async (r) => run(r, await tools(r)));
const titles = (file) => file.folders.flatMap((f) => f.prompts.map((p) => p.title));
const btn = (page, name) => page.getByRole('button', { name, exact: true });
module.exports = { P, DAY, lib, own, windows, tools, withBackup, titles, btn };
