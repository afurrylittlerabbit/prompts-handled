// Keeps the API key (encrypted), the chosen model and the thinking level in the extension's own database.
// None of them is ever put in chrome.storage, because the extension's script on claude.ai can read and change that.
// That script can ask background.js to switch to another of our models or levels, and to do nothing else in here but keep the person's OK.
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
  // 3: profiles can also describe a persona or a brand voice and hold sections of their own, and several can go with one prompt.
  // 4: what is typed in Claude's own message box, when the person presses Optimize above it.
  // 5: that message becomes a new prompt now, so the profiles that go with a prompt and the folder names are sent with it.
  const TERMS = 5;
  const agreed = async () => (await run('readonly', (s) => s.get('agreed')))?.terms === TERMS;
  const agree = () => run('readwrite', (s) => s.put({ terms: TERMS, at: Date.now() }, 'agreed'));
  const model = () => run('readonly', (s) => s.get('model'));
  const setModel = (id) => run('readwrite', (s) => s.put(id, 'model'));
  const level = () => run('readonly', (s) => s.get('level'));
  const setLevel = (id) => run('readwrite', (s) => s.put(id, 'level'));
  return { save, read, ending, remove, model, setModel, level, setLevel, agreed, agree };
})();
