// Keeps the API key (encrypted) and the chosen model in the extension's own database.
// Neither is ever put in chrome.storage, because the extension's script on claude.ai can read and change that.
const KeyStore = (() => {
  const open = () => new Promise((done, fail) => {
    setTimeout(() => fail(new Error('no answer from the database')), 5000);
    const r = indexedDB.open('prompts-handled', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('secret');
    r.onsuccess = () => done(r.result);
    r.onerror = () => fail(r.error);
  });
  async function run(mode, work) {
    const db = await open();
    try {
      return await new Promise((done, fail) => {
        const t = db.transaction('secret', mode), out = work(t.objectStore('secret'));
        t.oncomplete = () => done(out?.result);
        t.onerror = t.onabort = () => fail(t.error);
      });
    } finally { db.close(); }
  }

  async function save(key) {
    // This lock can't be copied out of the browser's database by any script, ours included.
    const lock = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, lock, new TextEncoder().encode(key));
    await run('readwrite', (s) => s.put({ lock, iv, sealed, ending: key.slice(-4) }, 'claude'));
  }
  async function read() {
    const row = await run('readonly', (s) => s.get('claude'));
    if (!row) return null;
    try { return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: row.iv }, row.lock, row.sealed)); }
    catch { throw new Error('damaged'); }
  }
  const ending = async () => (await run('readonly', (s) => s.get('claude')))?.ending ?? null;
  // Removing the key also takes back the OK to send things to Claude.
  const remove = () => run('readwrite', (s) => { s.delete('claude'); s.delete('agreed'); });
  // What the person agreed to may be sent. If that list ever grows, raise TERMS and everyone is asked again.
  // 2: what the person saved about their business, and searching the web for it.
  // 3: the whole profile, including who signs and the examples on it, and everything said while making one. Searching is gone, and only addresses the person gives are opened.
  // 4: searching the web again, but only when the person asks for it while making or changing a profile.
  const TERMS = 4;
  const agreed = async () => (await run('readonly', (s) => s.get('agreed')))?.terms === TERMS;
  const agree = () => run('readwrite', (s) => s.put({ terms: TERMS, at: Date.now() }, 'agreed'));
  const model = () => run('readonly', (s) => s.get('model'));
  const setModel = (id) => run('readwrite', (s) => s.put(id, 'model'));
  return { save, read, ending, remove, model, setModel, agreed, agree };
})();
