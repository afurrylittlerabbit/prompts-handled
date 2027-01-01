// The backup file that updates by itself: the offer, saving, older copies and saying no. See backup-tools.cjs.
const { test } = require('node:test'), assert = require('assert/strict'), { withLibrary, BUSINESS } = require('./helpers.cjs');
const { P, DAY, lib, own, windows, withBackup, titles, btn } = require('./backup-tools.cjs');

test('the offer comes after the first prompt of their own, and Not now is the end of it', withBackup({}, async (r, t) => {
  const { p } = r, offer = p.getByText('Keep your prompts and profiles safe');
  await r.open(); assert.equal(await offer.count(), 0, 'not for the examples alone'); assert.equal(await p.locator('#pl-safe').count(), 0);
  await btn(p, 'New prompt').first().click(); await r.button('Write it myself').click().catch(() => {}); await p.locator('#pl-body').fill('Say hello to the crew.'); await p.keyboard.press('Control+s'); await r.wait(400); await p.keyboard.press('Escape'); await r.wait();
  await offer.waitFor(); await btn(p, 'Not now').click(); await r.wait();
  assert.equal(await offer.count(), 0); assert.match(await p.locator('#pl-safe').innerText(), /Backups are off\s*Turn on/);
  await p.reload(); await r.wait(600); await r.open(); assert.equal(await offer.count(), 0, 'not asked again'); await p.locator('#pl-safe').waitFor();
  assert.deepEqual(await t.files(), {}); assert.equal(await r.sent(), 0);
}));

test('someone who already has prompts sets it up with the keyboard, and sees it in both places', withBackup(own(), async (r, t) => {
  const { p } = r; await r.ctx.addInitScript(windows);
  await r.open(); await btn(p, 'Set up backup').focus();
  const [s] = await Promise.all([r.ctx.waitForEvent('page'), p.keyboard.press('Enter')]);
  await s.locator('#backup .main').waitFor(); await s.waitForTimeout(300);
  assert.equal(await s.evaluate(() => document.activeElement.textContent), 'Choose where to save', 'the next step is ready for Enter');
  await s.keyboard.press('Enter'); await s.getByText('Last backup:').waitFor();
  const asked = JSON.parse(await s.evaluate(() => localStorage.getItem('asked')));
  assert.equal(asked.startIn, 'documents'); assert.match(asked.name, /^Prompts Handled Backup \d{4}-\d\d-\d\d \d{4}\.json$/);
  const files = await t.files(); assert.deepEqual(Object.keys(files), [asked.name]); assert.deepEqual(titles(files[asked.name]), ['Quote', 'Review']); assert.equal(files[asked.name].voices[0].name, 'Rivera Plumbing');
  await s.getByText('Google Drive folder').first().waitFor(); await p.bringToFront(); assert.equal(await p.getByText('Keep your prompts and profiles safe').count(), 0); assert.match(await p.locator('#pl-safe').innerText(), /^Automatic backup is on$/);
}));

test('changes are saved together, and looking, using, drafts and the key are not in it', withBackup(own(), async (r, t) => {
  const { p } = r, s = await t.setUp(), [name] = Object.keys(await t.files()); await s.fill('#key', `sk-ant-api03-${'x'.repeat(40)}`); await btn(s, 'Save key').click(); await s.waitForTimeout(300); await s.close(); await t.saved();
  const was = await t.writes();
  await p.bringToFront(); await r.open(); await p.keyboard.press('Enter'); await r.wait(); await p.keyboard.press('Control+Enter'); await r.wait(500); assert.match(await r.box(), /Quote text/);
  await r.sw.evaluate(() => chrome.storage.local.set({ 'draft:x': { at: 'x', body: 'half an idea' } })); await t.saved();
  assert.equal(await t.writes(), was, 'nothing changed in the library, so nothing was written');
  await t.add('One'); await t.add('Two'); await t.add('Three'); await t.saved();
  assert.equal(await t.writes(), was + 1, 'three quick changes, one save');
  const file = (await t.files())[name], text = JSON.stringify(file);
  assert.deepEqual(titles(file), ['Quote', 'Review', 'One', 'Two', 'Three']); assert.doesNotMatch(text, /sk-ant|xxxx|half an idea|draft/); assert.equal((await t.status()).at, file.saved);
}));

test('a prompt deleted today is still in an older copy, and Restore lets you pick it', withBackup(own(), async (r, t) => {
  const { p } = r, s = await t.setUp(), [name] = Object.keys(await t.files()); await s.close(); await t.saved();
  // Make the file a day old.
  const file = (await t.files())[name], then = file.saved - DAY; await t.put(name, { ...file, saved: then }); await r.sw.evaluate(async (at) => { const { backup } = await chrome.storage.local.get('backup'); await chrome.storage.local.set({ backup: { ...backup, at } }); }, then);
  await r.sw.evaluate(async () => { const { library } = await chrome.storage.local.get('library'); library.folders[0].prompts.length = 1; await chrome.storage.local.set({ library }); }); await t.saved();
  const now = (await t.files())[name]; assert.deepEqual([titles(now), now.older.map(titles)], [['Quote'], [['Quote', 'Review']]]);
  await p.bringToFront(); await r.open(); await p.locator('#pl-file').setInputFiles({ name, mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(now)) });
  await p.getByText('Which copy do you want?').waitFor();
  await p.getByRole('button', { name: /^Yesterday at .*2 prompts and 1 profile/ }).click(); await btn(p, 'Next').click(); await btn(p, 'Add to mine').click(); await p.getByText('Added 1 prompt').waitFor();
  assert.deepEqual((await r.prompts()).map((x) => x.title), ['Quote', 'Review']);
}));

test('Cancel in the Save window changes nothing, and Not now in Settings turns the offer off everywhere', withBackup(own(), async (r, t) => {
  const s = await t.settings(); await t.set(s, { cancel: true });
  await btn(s, 'Choose where to save').click(); await s.getByText('No file was picked').waitFor(); assert.equal(await t.status(), undefined); assert.deepEqual(await t.files(), {});
  await btn(s, 'I already have a backup').click(); await s.getByText('No file was picked').waitFor();
  await btn(s, 'Not now').click(); await s.getByText('Backups are off.').waitFor(); assert.equal((await t.status()).on, false);
  await r.p.bringToFront(); await r.open(); assert.equal(await r.p.getByText('Keep your prompts and profiles safe').count(), 0); await r.p.locator('#pl-safe').waitFor();
}));

test("Chrome's question: No leaves everything working, and Turn on again asks once more and goes on in the same file", withBackup(own(), async (r, t) => {
  const { p } = r, s = await t.setUp(), [name] = Object.keys(await t.files()); await t.access('prompt'); await s.reload(); await s.getByText('Keep your backup running').waitFor(); await s.waitForTimeout(200);
  await p.bringToFront(); await r.open(); assert.match(await p.locator('#pl-safe').innerText(), /Backup paused\s*Continue/); await s.bringToFront();
  await t.set(s, { answer: 'denied' }); await btn(s, 'Continue').click(); await s.getByText("Chrome wasn't allowed to save").waitFor(); assert.equal((await t.status()).on, false);
  await p.bringToFront(); assert.match(await p.locator('#pl-safe').innerText(), /Backups are off/);
  await t.add('Later'); await t.saved(); assert.deepEqual(titles((await t.files())[name]), ['Quote', 'Review'], 'off is off');
  await s.bringToFront(); await t.set(s, { answer: 'granted' }); await btn(s, 'Turn on again').click(); await s.getByText('Last backup:').waitFor();
  assert.deepEqual(Object.keys(await t.files()), [name]); assert.deepEqual(titles((await t.files())[name]), ['Quote', 'Review', 'Later']);
}));

test('access that ends when Settings closes shows in the library without waiting for a change, and nothing says it was saved', withBackup(own(), async (r, t) => {
  const { p } = r, s = await t.setUp(), at = (await t.status()).at; await p.bringToFront(); await r.open(); await p.getByText('Automatic backup is on').waitFor();
  await t.access('prompt'); await s.close({ runBeforeUnload: true }); await p.getByText('Backup paused').waitFor({ timeout: 5000 });
  await t.add('Later'); await t.saved(); assert.deepEqual(await t.status(), { on: true, at, name: (await t.status()).name, problem: 'access' });
}));

test('Settings opened for the key starts at the key, not at the backup', withBackup(own(), async (r) => {
  const { p } = r; await r.open(); await btn(p, 'New prompt').first().click(); await r.wait();
  const [s] = await Promise.all([r.ctx.waitForEvent('page'), btn(p, 'Open Settings').click()]); await s.locator('#backup').waitFor(); await s.waitForTimeout(400); assert.equal(await s.evaluate(() => document.activeElement.id), 'key');
}));

test('Back up now brings the same file up to date at once, and never makes a second one', withBackup(own(), async (r, t) => {
  const { p } = r, s = await t.setUp(), [name] = Object.keys(await t.files()); let downloads = 0; p.on('download', () => downloads++); await p.bringToFront(); await r.open();
  await t.add('Later'); await btn(p, 'Back up now').click(); await p.getByText(`Backed up. ${name} is up to date.`).waitFor({ timeout: 2500 });
  assert.deepEqual(Object.keys(await t.files()), [name]); assert.deepEqual(titles((await t.files())[name]), ['Quote', 'Review', 'Later']);
  await btn(p, 'Back up now').click(); await r.wait(400); assert.equal((await t.files())[name].older, undefined, 'pressing it again adds nothing');
  await r.sw.evaluate(() => { globalThis.FULL = true; }); await t.add('More'); await btn(p, 'Back up now').click(); await p.getByText("The backup didn't work").waitFor(); assert.match(await p.locator('#pl-safe').innerText(), /Backups stopped/);
  await r.sw.evaluate(() => { globalThis.FULL = false; }); assert.equal(downloads, 0); await s.close();
}));

test('Back up now leads to setting it up when there is no backup file yet, also after Not now', withBackup(own(), async (r) => {
  const { p } = r; await r.open(); await btn(p, 'Not now').click(); await r.wait();
  const [s] = await Promise.all([r.ctx.waitForEvent('page'), btn(p, 'Back up now').click()]); await s.getByText('Backups are off.').waitFor(); await s.waitForTimeout(300);
  assert.equal(await s.evaluate(() => document.activeElement.textContent), 'Choose where to save');
}));

test('replacing everything first puts what you have in the same file, as an older copy', withBackup(own(), async (r, t) => {
  const { p } = r; await t.setUp(); const [name] = Object.keys(await t.files()); let downloads = 0; p.on('download', () => downloads++); await p.bringToFront(); await r.open();
  await p.locator('#pl-file').setInputFiles({ name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ version: 3, folders: lib(P('n', 'New')).folders, voices: [], versions: {} })) });
  await btn(p, 'Replace mine').click(); await btn(p, 'Back up mine, then replace').click(); await p.getByText('Backup restored').waitFor(); await t.saved();
  const file = (await t.files())[name]; assert.deepEqual([titles(file), file.older.map(titles), downloads], [['New'], [['Quote', 'Review']], 0]);
}));
