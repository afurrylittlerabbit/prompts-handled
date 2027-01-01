// The backup file that updates by itself: lost files, failed saves, old files and moving it. See backup-tools.cjs.
const { test } = require('node:test'), assert = require('assert/strict'), { withLibrary, BUSINESS } = require('./helpers.cjs');
const { P, DAY, lib, own, windows, withBackup, titles, btn } = require('./backup-tools.cjs');

test('a file that was deleted is not quietly made again, and one button makes a new one', withBackup(own(), async (r, t) => {
  const { p } = r, s = await t.setUp(), [name] = Object.keys(await t.files());
  await r.sw.evaluate(async (n) => (await navigator.storage.getDirectory()).removeEntry(n), name); await t.add('Later'); await t.saved();
  assert.deepEqual(await t.files(), {}); assert.equal((await t.status()).problem, 'gone'); await s.getByText("can't be found or read").waitFor();
  await p.bringToFront(); await r.open(); assert.match(await p.locator('#pl-safe').innerText(), /Backups stopped\s*Fix/); await s.bringToFront();
  await t.set(s, { pick: 'New.json' }); await btn(s, 'Save a new backup file').click(); await s.getByText('Last backup:').waitFor();
  assert.deepEqual(titles((await t.files())['New.json']), ['Quote', 'Review', 'Later']); await p.bringToFront(); assert.match(await p.locator('#pl-safe').innerText(), /^Automatic backup is on$/);
}));

test('a save that fails leaves the last good file alone, says so, and Try again works', withBackup(own(), async (r, t) => {
  const s = await t.setUp(), [name] = Object.keys(await t.files()), before = (await t.files())[name];
  await r.sw.evaluate(() => { globalThis.FULL = true; }); await t.add('Later'); await t.saved();
  assert.deepEqual((await t.files())[name], before); assert.deepEqual([(await t.status()).problem, (await t.status()).at], ['failed', before.saved]);
  await s.getByText("The last backup didn't work").waitFor(); await btn(s, 'Try again').click(); await s.getByText("It still doesn't work").waitFor();
  await r.sw.evaluate(() => { globalThis.FULL = false; }); await btn(s, 'Try again').click(); await s.getByText('Last backup:').waitFor(); assert.deepEqual(titles((await t.files())[name]), ['Quote', 'Review', 'Later']);
  // Something else saved under our name is not ours to replace.
  await t.put(name, 'My shopping list'); await t.add('More'); await t.saved(); assert.equal((await t.status()).problem, 'gone');
  assert.equal(await r.sw.evaluate(async (n) => (await (await (await navigator.storage.getDirectory()).getFileHandle(n)).getFile()).text(), name), 'My shopping list');
}));

test('after reinstalling: the old file is read, comes back, and goes on as the same file with nothing lost', withBackup(own({ voices: [], library: lib(P('z', 'New here')) }), async (r, t) => {
  const old = { app: 'Prompts Handled', version: 3, openKey: 'Alt+KeyQ', folders: lib(P('a', 'Quote'), P('b', 'Review')).folders, voices: [BUSINESS], versions: { a: [{ at: 5, title: 'Quote', body: 'Older words' }] }, saved: Date.now() - 1000, older: [{ version: 3, folders: lib(P('c', 'Long ago')).folders, voices: [], versions: {}, saved: Date.now() - 9 * DAY }] };
  await t.put('Old.json', old); const s = await t.settings(); await t.set(s, { pick: 'Old.json' });
  await btn(s, 'I already have a backup').click(); await s.getByText('We found your backup').waitFor(); assert.equal(await s.locator('#backup-copy option').count(), 2);
  assert.deepEqual((await t.files())['Old.json'], old, 'only read so far');
  await btn(s, 'Bring it back').click(); await s.getByText('2 prompts and 1 profile brought back').waitFor();
  assert.deepEqual((await r.prompts()).map((x) => x.title), ['New here', 'Quote', 'Review']); assert.equal((await r.store())['versions:a'][0].body, 'Older words');
  await btn(s, 'Save to the same file').click(); await s.getByText('Last backup:').waitFor();
  assert.equal(JSON.parse(await s.evaluate(() => localStorage.getItem('asked'))).startIn, 'Old.json');
  const files = await t.files(); assert.deepEqual(Object.keys(files), ['Old.json']); assert.deepEqual(titles(files['Old.json']), ['New here', 'Quote', 'Review']); assert.deepEqual(files['Old.json'].older.map(titles), [['Quote', 'Review'], ['Long ago']]);
}));

test('an old file that is not brought back still keeps what it held, and a wrong file or Cancel changes nothing', withBackup(own({ library: lib(P('z', 'New here')) }), async (r, t) => {
  const old = require('../fixtures/backup-1.7.1.json'), s = await t.settings(); await t.put('notes.json', '{"a":1}'); await t.put('Old.json', old);
  await t.set(s, { pick: 'notes.json' }); await btn(s, 'I already have a backup').click(); await s.getByText("isn't a Prompts Handled backup").waitFor();
  await t.set(s, { pick: 'Old.json' }); await btn(s, 'I already have a backup').click(); await btn(s, 'Cancel').click(); await s.getByText("wasn't changed").waitFor(); assert.deepEqual((await t.files())['Old.json'], old); assert.equal(await t.status(), undefined);
  await btn(s, 'I already have a backup').click(); await btn(s, 'Skip this').click(); await btn(s, 'Save to the same file').click(); await s.getByText('Last backup:').waitFor();
  const file = (await t.files())['Old.json']; assert.deepEqual(titles(file), ['New here']); assert.deepEqual(titles(file.older[0]), titles(old)); assert.equal((await r.prompts()).length, 1);
}));

test('Change location takes the older copies along, and Turn off stops it', withBackup(own(), async (r, t) => {
  const s = await t.setUp(), [name] = Object.keys(await t.files()), first = (await t.files())[name], older = [{ ...first, saved: first.saved - 3 * DAY }]; await t.put(name, { ...first, older });
  await t.set(s, { cancel: true }); await btn(s, 'Change location').click(); await s.getByText('No file was picked').waitFor(); assert.equal((await t.status()).name, name);
  await t.set(s, { cancel: null, pick: 'Drive.json' }); await btn(s, 'Change location').click(); await s.getByText('Saved to Drive.json').waitFor();
  assert.equal((await t.files())['Drive.json'].older.length, 1); assert.deepEqual(titles((await t.files())[name]), ['Quote', 'Review'], 'the first file stays');
  await btn(s, 'Turn off').click(); await s.getByText('Backups are off.').waitFor(); await t.add('Later'); await t.saved(); assert.deepEqual(titles((await t.files())['Drive.json']), ['Quote', 'Review']);
}));

test("a key that was typed but not saved isn't lost by setting up a backup", withBackup(own(), async (r, t) => {
  const s = await t.settings(); await s.fill('#key', 'half a key'); await btn(s, 'Choose where to save').click(); await s.getByText('Last backup:').waitFor(); await s.waitForTimeout(500); assert.equal(await s.inputValue('#key'), 'half a key');
}));

test("a browser that can't do this is never offered it, and Back up still works", withLibrary({ ...own(), args: ['--disable-blink-features=FileSystemAccess,FileSystemAccessLocal'] }, async (r) => {
  const { p } = r; assert.ok(!await p.evaluate(() => 'showSaveFilePicker' in window));
  const s = await r.ctx.newPage(); await s.goto(`chrome-extension://${r.sw.url().split('/')[2]}/settings.html`); await s.waitForTimeout(500); assert.ok(!await s.locator('#backup').isVisible()); assert.equal(await s.evaluate(() => document.activeElement.id), 'key');
  await p.bringToFront(); await r.open(); assert.equal(await p.getByText('Keep your prompts and profiles safe').count(), 0); const [file] = await Promise.all([p.waitForEvent('download'), btn(p, 'Back up').click()]); assert.match(file.suggestedFilename(), /^Prompts Handled Backup/);
}));

test("a script on claude.ai's page can't touch the backup", withBackup(own(), async (r, t) => {
  await t.setUp(); await r.p.bringToFront();
  assert.deepEqual(await r.p.evaluate(async () => [typeof chrome?.storage, (await indexedDB.databases()).map((d) => d.name).filter((n) => /backup/.test(n))]), ['undefined', []]);
}));
