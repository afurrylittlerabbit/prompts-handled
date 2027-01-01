// The backup file that updates by itself. The person picks the file on the settings page (settings-backup.js), and background.js writes it from then on.
// Chrome's way into that file is kept in a database of our own, because the extension's script on claude.ai can read chrome.storage.
// What chrome.storage does hold is `backup`, so the library can say how it is going: { on, at, name, problem }.
//   at        when the file was last written and read back
//   problem   access: Chrome has to ask the person first. gone: the file isn't there or isn't ours anymore. failed: writing didn't work
const BackupFile = (() => {
  const open = () => new Promise((done, fail) => {
    const r = indexedDB.open('prompts-handled-backup', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('file');
    r.onsuccess = () => done(r.result);
    r.onerror = () => fail(r.error);
  });
  async function run(mode, work) {
    const db = await open();
    try {
      return await new Promise((done, fail) => {
        const t = db.transaction('file', mode), out = work(t.objectStore('file'));
        t.oncomplete = () => done(out?.result);
        t.onerror = t.onabort = () => fail(t.error);
      });
    } finally { db.close(); }
  }
  const handle = () => run('readonly', (s) => s.get('handle'));
  const use = (h) => run('readwrite', (s) => s.put(h, 'handle'));
  // Chrome's Save window empties a file the moment it is picked. So what a file holds is put here first, and goes back in with the next save.
  const keep = (data) => run('readwrite', (s) => (data ? s.put(data, 'kept') : s.delete('kept')));
  const kept = () => run('readonly', (s) => s.get('kept'));

  // What a backup file holds, or null when it isn't one.
  async function read(h) {
    const f = await h.getFile(), text = await f.text();
    let data = null;
    try { data = JSON.parse(text); } catch { /* not a backup */ }
    return { empty: !text.trim(), data: Array.isArray(data?.folders) ? { ...data, saved: Number.isFinite(data.saved) ? data.saved : f.lastModified } : null };
  }

  const problemIn = (e) => ({ NotAllowedError: 'access', NotFoundError: 'gone' }[e?.name] ?? 'failed');
  // Brings the file up to date and gives back how that went. Chrome would quietly make a new file when this one was moved or deleted, so it is read first.
  async function write(h, was, all, before) {
    if (!h) return { problem: 'gone' };
    try {
      if (await h.queryPermission({ mode: 'readwrite' }) !== 'granted') return { problem: 'access' };
      const safe = await kept(), { empty, data } = await read(h), old = data ?? safe ?? null;
      if (!empty && !data) return { problem: 'gone' };        // something else was saved over it. Not ours to replace
      const { file, same } = PLData.nextBackup(old, PLData.backupOf(all, Date.now()), old?.saved === was.at, before);
      if (same && data) { await keep(null); return { at: old.saved }; }
      const text = JSON.stringify(file, null, 2), out = await h.createWritable();
      try { await out.write(text); await out.close(); } catch (e) { await out.abort().catch(() => {}); throw e; }
      if (await (await h.getFile()).text() !== text) return { problem: 'failed' };
      await keep(null);
      return { at: file.saved };
    } catch (e) { console.warn('[Prompts Handled]', e); return { problem: problemIn(e) }; }
  }
  // Writes the file and says in chrome.storage how it went. `before` is for right before everything gets replaced.
  async function save(h, before = false) {
    const all = await chrome.storage.local.get(null), was = all.backup ?? {}, got = await write(h, was, all, before), now = { on: true, at: got.at ?? was.at, name: h?.name ?? was.name, problem: got.problem };
    if (JSON.stringify(now) !== JSON.stringify({ on: was.on, at: was.at, name: was.name, problem: was.problem })) await chrome.storage.local.set({ backup: now });
    return now;
  }
  return { handle, use, keep, read, save };
})();
